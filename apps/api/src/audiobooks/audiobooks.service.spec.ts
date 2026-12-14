import { BadGatewayException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AudiobooksService } from './audiobooks.service';

describe('AudiobooksService', () => {
  const config = {
    get: jest.fn().mockReturnValue('test-elevenlabs-key'),
  } as unknown as ConfigService;
  let service: AudiobooksService;
  let fetchSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new AudiobooksService(config);
    fetchSpy = jest.spyOn(global, 'fetch');
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  it('sends audiobook text to ElevenLabs and returns the MP3 bytes', async () => {
    const audio = Uint8Array.from([1, 2, 3]).buffer;
    fetchSpy.mockResolvedValue({
      ok: true,
      arrayBuffer: async () => audio,
    });

    await expect(service.generate({ text: 'A story.', voiceId: 'voice_123' })).resolves.toEqual(
      Buffer.from([1, 2, 3]),
    );
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://api.elevenlabs.io/v1/text-to-speech/voice_123/stream?output_format=mp3_44100_128',
      expect.objectContaining({
        headers: expect.objectContaining({ 'xi-api-key': 'test-elevenlabs-key' }),
        body: JSON.stringify({ text: 'A story.', model_id: 'eleven_multilingual_v2' }),
      }),
    );
  });

  it('splits long audiobooks into provider-sized requests and joins their audio', async () => {
    fetchSpy
      .mockResolvedValueOnce({ ok: true, arrayBuffer: async () => Uint8Array.from([1]).buffer })
      .mockResolvedValueOnce({ ok: true, arrayBuffer: async () => Uint8Array.from([2]).buffer });

    const audio = await service.generate({ text: 'word '.repeat(1_001), voiceId: 'voice_123' });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(audio).toEqual(Buffer.from([1, 2]));
  });

  it('returns an explicit error when ElevenLabs rejects a generation request', async () => {
    fetchSpy.mockResolvedValue({ ok: false, status: 429 });

    await expect(service.generate({ text: 'A story.', voiceId: 'voice_123' })).rejects.toBeInstanceOf(
      BadGatewayException,
    );
  });

  it('fails clearly when the ElevenLabs API key is missing', async () => {
    (config.get as jest.Mock).mockReturnValueOnce(undefined);

    await expect(service.generate({ text: 'A story.', voiceId: 'voice_123' })).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
