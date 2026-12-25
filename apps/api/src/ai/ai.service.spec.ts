import { BadGatewayException, BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AiService } from './ai.service';

describe('AiService', () => {
  const config = {
    get: jest.fn((key: string) => ({
      OPENROUTER_API_KEY: 'test-openrouter-key',
      OPENROUTER_MODEL: 'test/model',
    })[key]),
  } as unknown as ConfigService;
  let service: AiService;
  let fetchSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new AiService(config);
    fetchSpy = jest.spyOn(global, 'fetch');
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  it('sends the selected excerpt and question to OpenRouter', async () => {
    fetchSpy.mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: '  A concise answer.  ' } }] }),
    });

    await expect(service.ask({ context: 'A book excerpt.', question: 'What does it mean?' }))
      .resolves.toEqual({ answer: 'A concise answer.' });
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://openrouter.ai/api/v1/chat/completions',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer test-openrouter-key' }),
        body: expect.stringContaining('"model":"test/model"'),
      }),
    );
    expect(fetchSpy.mock.calls[0][1].body).toContain('A book excerpt.');
    expect(fetchSpy.mock.calls[0][1].body).toContain('What does it mean?');
  });

  it('returns an explicit error when OpenRouter rejects a request', async () => {
    fetchSpy.mockResolvedValue({ ok: false, status: 429 });

    await expect(service.ask({ context: 'Excerpt.', question: 'Question?' }))
      .rejects.toBeInstanceOf(BadGatewayException);
  });

  it('fails clearly when the OpenRouter API key is missing', async () => {
    (config.get as jest.Mock).mockReturnValueOnce(undefined);

    await expect(service.ask({ context: 'Excerpt.', question: 'Question?' }))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('rejects empty excerpts or questions without contacting OpenRouter', async () => {
    await expect(service.ask({ context: '  ', question: 'Question?' }))
      .rejects.toBeInstanceOf(BadRequestException);
    await expect(service.ask({ context: 'Excerpt.', question: '  ' }))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('requests a JSON response and token limit when asked', async () => {
    fetchSpy.mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: '{"matches":[]}' } }] }),
    });

    await expect(service.complete('System prompt.', 'User prompt.', { json: true, maxTokens: 300 }))
      .resolves.toBe('{"matches":[]}');
    const body = JSON.parse(fetchSpy.mock.calls[0][1].body);
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.max_tokens).toBe(300);
    expect(service.isConfigured()).toBe(true);
  });
});
