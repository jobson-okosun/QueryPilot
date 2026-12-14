declare module 'sql.js' {
  export interface Statement {
    run(values?: unknown[]): void;
    step(): boolean;
    getAsObject(params?: unknown[]): Record<string, unknown>;
    getColumnNames(): string[];
    free(): void;
  }

  export interface Database {
    run(sql: string, params?: unknown[]): Database;
    prepare(sql: string, params?: unknown[]): Statement;
    close(): void;
  }

  export interface SqlJsStatic {
    Database: new (data?: ArrayLike<number> | Buffer | null) => Database;
  }

  export interface InitSqlJsOptions {
    locateFile?: (url: string, scriptDirectory: string) => string;
  }

  export default function initSqlJs(config?: InitSqlJsOptions): Promise<SqlJsStatic>;
}

