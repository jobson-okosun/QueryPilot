declare const process: {
  env: Record<string, string | undefined>;
};

interface VercelRequest {
  method?: string;
  body?: {
    provider?: 'openai' | 'gemini';
    userMessage?: string;
    systemPrompt?: string;
  };
}

interface VercelResponse {
  status: (code: number) => VercelResponse;
  json: (data: unknown) => void;
}

function getGeminiEndpoint(key: string): string {
  return `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(
    key
  )}`;
}

function parseJsonPayload(rawText: string): Record<string, unknown> {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned) as Record<string, unknown>;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === 'GET') {
    return res.status(200).json({
      providers: {
        gemini: Boolean(process.env.GEMINI_API_KEY),
        openai: Boolean(process.env.OPENAI_API_KEY),
      },
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { provider = 'gemini', userMessage, systemPrompt } = req.body ?? {};
  if (!userMessage || !systemPrompt) {
    return res.status(400).json({ error: 'Missing prompt payload' });
  }

  try {
    if (provider === 'gemini') {
      const key = process.env.GEMINI_API_KEY;
      if (!key) {
        return res.status(400).json({
          error:
            'GEMINI_API_KEY is not configured on the server. Use Demo mode or add a session key in Model settings.',
        });
      }

      const upstream = await fetch(getGeminiEndpoint(key), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userMessage }] }],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json',
          },
        }),
      });

      if (!upstream.ok) {
        const msg = await upstream.text();
        return res.status(upstream.status).json({ error: msg.slice(0, 300) });
      }

      const data = await upstream.json();
      const raw = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}';
      const parsed = parseJsonPayload(raw);
      return res.status(200).json({
        ...parsed,
        tokens: data.usageMetadata?.totalTokenCount,
        model: 'gemini-3.5-flash-lite',
      });
    }

    const openaiKey = process.env.OPENAI_API_KEY;
    if (!openaiKey) {
      return res.status(400).json({
        error:
          'OPENAI_API_KEY is not configured on the server. Use Demo mode or add a session key in Model settings.',
      });
    }

    const upstream = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${openaiKey}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userMessage },
        ],
      }),
    });

    if (!upstream.ok) {
      const msg = await upstream.text();
      return res.status(upstream.status).json({ error: msg.slice(0, 300) });
    }

    const data = await upstream.json();
    const raw = data.choices?.[0]?.message?.content ?? '{}';
    const parsed = parseJsonPayload(raw);
    return res.status(200).json({
      ...parsed,
      tokens: data.usage?.total_tokens,
      model: data.model ?? 'gpt-4o-mini',
    });
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Unexpected server error',
    });
  }
}
