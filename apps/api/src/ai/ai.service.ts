import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AskBookCompanionDto } from './dto/ask-book-companion.dto';

const OPENROUTER_API_URL = 'https://openrouter.ai/api/v1/chat/completions';

export type CompleteOptions = {
  json?: boolean;
  maxTokens?: number;
  timeoutMs?: number;
};

@Injectable()
export class AiService {
  constructor(private readonly configService: ConfigService) {}

  isConfigured(): boolean {
    return Boolean(this.configService.get<string>('OPENROUTER_API_KEY'));
  }

  async complete(
    system: string,
    userContent: string,
    options: CompleteOptions = {},
  ): Promise<string> {
    const apiKey = this.configService.get<string>('OPENROUTER_API_KEY');
    if (!apiKey) {
      throw new ServiceUnavailableException('The book companion is not configured.');
    }

    let response: globalThis.Response;
    try {
      response = await fetch(OPENROUTER_API_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'X-Title': 'ReadSphere',
        },
        body: JSON.stringify({
          model: this.configService.get<string>('OPENROUTER_MODEL') || 'openai/gpt-4o-mini',
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: userContent },
          ],
          ...(options.json ? { response_format: { type: 'json_object' } } : {}),
          ...(options.maxTokens ? { max_tokens: options.maxTokens } : {}),
        }),
        signal: AbortSignal.timeout(options.timeoutMs ?? 45_000),
      });
    } catch {
      throw new BadGatewayException('Could not reach the OpenRouter AI service.');
    }

    if (!response.ok) {
      throw new BadGatewayException(
        `The OpenRouter AI service failed with status ${response.status}.`,
      );
    }

    const payload = await response.json().catch(() => null) as {
      choices?: { message?: { content?: unknown } }[];
    } | null;
    const answer = payload?.choices?.[0]?.message?.content;
    if (typeof answer !== 'string' || !answer.trim()) {
      throw new BadGatewayException('The OpenRouter AI service returned an empty answer.');
    }

    return answer.trim();
  }

  async ask({ context, question }: AskBookCompanionDto): Promise<{ answer: string }> {
    const excerpt = context.trim();
    const prompt = question.trim();
    if (!excerpt || !prompt) {
      throw new BadRequestException('A book excerpt and question are required.');
    }

    const answer = await this.complete(
      "You are ReadSphere's book companion. Answer the reader using the provided book excerpt as your source. Keep answers clear and concise. For word meanings, explain how the word is used in this excerpt. If the excerpt does not contain enough information, say so rather than inventing details.",
      `Book excerpt:\n${excerpt}\n\nReader question:\n${prompt}`,
    );
    return { answer };
  }
}
