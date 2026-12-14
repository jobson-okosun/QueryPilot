import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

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

function querypilotApiMiddleware(env: Record<string, string>): Plugin {
  return {
    name: 'querypilot-api-middleware',
    configureServer(server) {
      server.middlewares.use('/api/generate', async (req, res) => {
        res.setHeader('Content-Type', 'application/json');

        if (req.method === 'GET') {
          res.statusCode = 200;
          res.end(
            JSON.stringify({
              providers: {
                gemini: Boolean(env.GEMINI_API_KEY),
                openai: Boolean(env.OPENAI_API_KEY),
              },
            })
          );
          return;
        }

        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end(JSON.stringify({ error: 'Method not allowed' }));
          return;
        }

        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          }
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as {
            provider?: 'openai' | 'gemini';
            userMessage?: string;
            systemPrompt?: string;
          };

          const { provider = 'gemini', userMessage, systemPrompt } = body;
          if (!userMessage || !systemPrompt) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: 'Missing prompt payload' }));
            return;
          }

          if (provider === 'gemini') {
            const key = env.GEMINI_API_KEY;
            if (!key) {
              res.statusCode = 400;
              res.end(
                JSON.stringify({
                  error: 'GEMINI_API_KEY is not configured in .env.local.',
                })
              );
              return;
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
              res.statusCode = upstream.status;
              res.end(JSON.stringify({ error: msg.slice(0, 300) }));
              return;
            }

            const data = (await upstream.json()) as {
              candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
              usageMetadata?: { totalTokenCount?: number };
            };
            const raw = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}';
            const parsed = parseJsonPayload(raw);
            res.statusCode = 200;
            res.end(
              JSON.stringify({
                ...parsed,
                tokens: data.usageMetadata?.totalTokenCount,
                model: 'gemini-3.5-flash-lite',
              })
            );
            return;
          }

          const openaiKey = env.OPENAI_API_KEY;
          if (!openaiKey) {
            res.statusCode = 400;
            res.end(
              JSON.stringify({
                error: 'OPENAI_API_KEY is not configured in .env.local.',
              })
            );
            return;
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
            res.statusCode = upstream.status;
            res.end(JSON.stringify({ error: msg.slice(0, 300) }));
            return;
          }

          const data = (await upstream.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
            usage?: { total_tokens?: number };
            model?: string;
          };
          const raw = data.choices?.[0]?.message?.content ?? '{}';
          const parsed = parseJsonPayload(raw);
          res.statusCode = 200;
          res.end(
            JSON.stringify({
              ...parsed,
              tokens: data.usage?.total_tokens,
              model: data.model ?? 'gpt-4o-mini',
            })
          );
        } catch (err) {
          res.statusCode = 500;
          res.end(
            JSON.stringify({
              error: err instanceof Error ? err.message : 'Unexpected dev server error',
            })
          );
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react(), tailwindcss(), querypilotApiMiddleware(env)],
  };
});
