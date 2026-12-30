import { Response } from 'express';
import { SpacePublicController } from './space-public.controller';
import { SpaceService } from './space.service';

describe('SpacePublicController media streaming', () => {
  const space = { getMedia: jest.fn() } as unknown as SpaceService;
  const controller = new SpacePublicController(space);
  const audio = Buffer.from('0123456789');

  function createResponse() {
    const headers: Record<string, string> = {};
    return {
      headers,
      status: jest.fn().mockReturnThis(),
      setHeader: jest.fn((name: string, value: string) => {
        headers[name] = value;
      }),
      send: jest.fn().mockReturnThis(),
    } as unknown as Response & { headers: Record<string, string>; status: jest.Mock; send: jest.Mock };
  }

  beforeEach(() => {
    jest.clearAllMocks();
    (space.getMedia as jest.Mock).mockResolvedValue({ mimeType: 'audio/mpeg', buffer: audio });
  });

  it('returns the requested byte range with 206 and Content-Range', async () => {
    const res = createResponse();

    await controller.getMedia('media-1', 'bytes=2-5', res);

    expect(res.status).toHaveBeenCalledWith(206);
    expect(res.headers['Accept-Ranges']).toBe('bytes');
    expect(res.headers['Content-Type']).toBe('audio/mpeg');
    expect(res.headers['Content-Range']).toBe('bytes 2-5/10');
    expect(res.headers['Content-Length']).toBe('4');
    expect(res.send).toHaveBeenCalledWith(audio.subarray(2, 6));
  });

  it('serves an open-ended range to the end of the file', async () => {
    const res = createResponse();

    await controller.getMedia('media-1', 'bytes=6-', res);

    expect(res.status).toHaveBeenCalledWith(206);
    expect(res.headers['Content-Range']).toBe('bytes 6-9/10');
    expect(res.send).toHaveBeenCalledWith(audio.subarray(6));
  });

  it('serves a suffix range from the end of the file', async () => {
    const res = createResponse();

    await controller.getMedia('media-1', 'bytes=-3', res);

    expect(res.status).toHaveBeenCalledWith(206);
    expect(res.headers['Content-Range']).toBe('bytes 7-9/10');
    expect(res.send).toHaveBeenCalledWith(audio.subarray(7));
  });

  it('rejects a range past the end with 416', async () => {
    const res = createResponse();

    await controller.getMedia('media-1', 'bytes=20-30', res);

    expect(res.status).toHaveBeenCalledWith(416);
    expect(res.headers['Content-Range']).toBe('bytes */10');
    expect(res.send).toHaveBeenCalledWith();
  });

  it('returns the full file when there is no range header', async () => {
    const res = createResponse();

    await controller.getMedia('media-1', undefined, res);

    expect(res.status).not.toHaveBeenCalled();
    expect(res.headers['Accept-Ranges']).toBe('bytes');
    expect(res.headers['Content-Length']).toBe('10');
    expect(res.send).toHaveBeenCalledWith(audio);
  });
});
