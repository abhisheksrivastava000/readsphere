import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GenerateAudiobookDto } from './dto/generate-audiobook.dto';

const ELEVENLABS_API_URL = 'https://api.elevenlabs.io/v1/text-to-speech';
const MAX_CHUNK_LENGTH = 4_500;

@Injectable()
export class AudiobooksService {
  constructor(private readonly configService: ConfigService) {}

  async generate({ text, voiceId }: GenerateAudiobookDto): Promise<Buffer> {
    const apiKey = this.configService.get<string>('ELEVENLABS_API_KEY');
    if (!apiKey) {
      throw new ServiceUnavailableException('Audiobook generation is not configured.');
    }

    const normalizedText = text.trim();
    if (!normalizedText) {
      throw new BadRequestException('Text is required to generate an audiobook.');
    }

    const chunks = this.splitText(normalizedText);
    const audioParts: Buffer[] = [];

    for (const chunk of chunks) {
      let response: globalThis.Response;
      try {
        response = await fetch(
          `${ELEVENLABS_API_URL}/${encodeURIComponent(voiceId)}/stream?output_format=mp3_44100_128`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'xi-api-key': apiKey,
            },
            body: JSON.stringify({
              text: chunk,
              model_id: 'eleven_multilingual_v2',
            }),
            signal: AbortSignal.timeout(120_000),
          },
        );
      } catch {
        throw new BadGatewayException('Could not reach the ElevenLabs text-to-speech service.');
      }

      if (!response.ok) {
        throw new BadGatewayException(
          `ElevenLabs audiobook generation failed with status ${response.status}.`,
        );
      }

      audioParts.push(Buffer.from(await response.arrayBuffer()));
    }

    return Buffer.concat(audioParts);
  }

  private splitText(text: string): string[] {
    const chunks: string[] = [];
    let remaining = text;

    while (remaining.length > MAX_CHUNK_LENGTH) {
      const segment = remaining.slice(0, MAX_CHUNK_LENGTH);
      const lastSpace = segment.lastIndexOf(' ');
      const lastNewline = segment.lastIndexOf('\n');
      const boundary = Math.max(lastSpace, lastNewline);
      const splitAt = boundary > 0 ? boundary : MAX_CHUNK_LENGTH;

      chunks.push(remaining.slice(0, splitAt));
      remaining = remaining.slice(splitAt).trimStart();
    }

    if (remaining) chunks.push(remaining);
    return chunks;
  }
}
