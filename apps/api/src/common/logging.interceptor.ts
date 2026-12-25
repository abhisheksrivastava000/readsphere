import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Observable, catchError, finalize, throwError } from 'rxjs';

type LoggedRequest = {
  method?: string;
  originalUrl?: string;
  url?: string;
  headers?: Record<string, string | string[] | undefined>;
  user?: { id?: string };
};

type LoggedResponse = {
  statusCode?: number;
  setHeader?: (name: string, value: string) => void;
};

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const http = context.switchToHttp();
    const request = http.getRequest<LoggedRequest>();
    const response = http.getResponse<LoggedResponse>();
    const startedAt = Date.now();
    const headerId = request.headers?.['x-request-id'];
    const requestId =
      (Array.isArray(headerId) ? headerId[0] : headerId) || randomUUID();
    response.setHeader?.('x-request-id', requestId);
    const path = (request.originalUrl || request.url || '').split('?')[0];
    let errorStatus: number | null = null;

    const write = (statusCode: number, level: 'info' | 'error') => {
      const line = JSON.stringify({
        level,
        event: 'http.request',
        requestId,
        method: request.method,
        path,
        statusCode,
        durationMs: Date.now() - startedAt,
        userId: request.user?.id ?? null,
        timestamp: new Date().toISOString(),
      });
      if (level === 'error') console.error(line);
      else console.log(line);
    };

    return next.handle().pipe(
      catchError((error: { getStatus?: () => number; status?: number }) => {
        errorStatus = error?.getStatus?.() ?? error?.status ?? 500;
        write(errorStatus, errorStatus >= 500 ? 'error' : 'info');
        return throwError(() => error);
      }),
      finalize(() => {
        if (errorStatus === null) write(response.statusCode ?? 200, 'info');
      }),
    );
  }
}
