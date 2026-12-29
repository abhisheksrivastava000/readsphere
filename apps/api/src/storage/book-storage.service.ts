import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { createHash, randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import { Express } from 'express';

export type BookFormat = 'PDF' | 'EPUB';

@Injectable()
export class BookStorageService {
  private readonly logger = new Logger(BookStorageService.name);
  private client?: S3Client;

  constructor(private readonly config: ConfigService) {}

  async store(file: Express.Multer.File): Promise<{ storageKey: string; format: BookFormat; checksum: string }> {
    const format = this.getFormat(file.originalname);
    this.validateFileSignature(file.buffer, format);
    const client = this.getClient();
    const bucket = this.getBucket();
    const storageKey = `books/${randomUUID()}.${format.toLowerCase()}`;
    const checksum = createHash('sha256').update(file.buffer).digest('hex');
    try {
      await this.ensureBucket(client, bucket);
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: storageKey,
          Body: file.buffer,
          ContentLength: file.size,
          ContentType: format === 'PDF' ? 'application/pdf' : 'application/epub+zip',
        }),
      );
    } catch (error) {
      this.logger.error(
        'Could not store uploaded book in S3-compatible storage',
        error instanceof Error ? error.stack : undefined,
      );
      throw new ServiceUnavailableException(
        'Book storage is unavailable or rejected the upload. Check the storage endpoint, credentials, and bucket access.',
      );
    }
    return { storageKey, format, checksum };
  }

  async remove(storageKey: string): Promise<void> {
    await this.getClient().send(
      new DeleteObjectCommand({ Bucket: this.getBucket(), Key: storageKey }),
    );
  }

  async read(storageKey: string): Promise<Buffer> {
    return this.readObject(storageKey, 'The purchased book file is temporarily unavailable.');
  }

  async readAudio(storageKey: string): Promise<Buffer> {
    return this.readObject(storageKey, 'The narration audio is temporarily unavailable.');
  }

  async putMedia(storageKey: string, buffer: Buffer, contentType: string): Promise<void> {
    const client = this.getClient();
    const bucket = this.getBucket();
    try {
      await this.ensureBucket(client, bucket);
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: storageKey,
          Body: buffer,
          ContentLength: buffer.length,
          ContentType: contentType,
        }),
      );
    } catch (error) {
      this.logger.error(
        'Could not store post image in S3-compatible storage',
        error instanceof Error ? error.stack : undefined,
      );
      throw new ServiceUnavailableException('Image storage is unavailable or rejected the upload.');
    }
  }

  async readMedia(storageKey: string): Promise<Buffer> {
    return this.readObject(storageKey, 'The image is temporarily unavailable.');
  }

  async putFeedMedia(storageKey: string, buffer: Buffer, contentType: string): Promise<void> {
    const client = this.getClient();
    const bucket = this.getBucket();
    try {
      await this.ensureBucket(client, bucket);
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: storageKey,
          Body: buffer,
          ContentLength: buffer.length,
          ContentType: contentType,
        }),
      );
    } catch (error) {
      this.logger.error(
        'Could not store podcast media in S3-compatible storage',
        error instanceof Error ? error.stack : undefined,
      );
      throw new ServiceUnavailableException('Podcast storage is unavailable or rejected the upload.');
    }
  }

  async readFeedMedia(storageKey: string): Promise<Buffer> {
    return this.readObject(storageKey, 'The podcast episode is temporarily unavailable.');
  }

  async putAudio(storageKey: string, buffer: Buffer): Promise<void> {
    const client = this.getClient();
    const bucket = this.getBucket();
    try {
      await this.ensureBucket(client, bucket);
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: storageKey,
          Body: buffer,
          ContentLength: buffer.length,
          ContentType: 'audio/mpeg',
        }),
      );
    } catch (error) {
      this.logger.error(
        'Could not store narration audio in S3-compatible storage',
        error instanceof Error ? error.stack : undefined,
      );
      throw new ServiceUnavailableException('Audio storage is unavailable or rejected the upload.');
    }
  }

  private async readObject(storageKey: string, message: string): Promise<Buffer> {
    try {
      const object = await this.getClient().send(
        new GetObjectCommand({ Bucket: this.getBucket(), Key: storageKey }),
      );
      if (!object.Body) {
        throw new Error('Stored file has no content.');
      }
      return Buffer.from(await object.Body.transformToByteArray());
    } catch (error) {
      this.logger.error(
        'Could not retrieve file from S3-compatible storage',
        error instanceof Error ? error.stack : undefined,
      );
      throw new ServiceUnavailableException(message);
    }
  }

  assertConfigured(): void {
    this.getClient();
  }

  private getClient(): S3Client {
    if (this.client) return this.client;
    const accessKeyId = this.config.get<string>('MINIO_ACCESS_KEY');
    const secretAccessKey = this.config.get<string>('MINIO_SECRET_KEY');
    if (!accessKeyId || !secretAccessKey) {
      throw new ServiceUnavailableException('Book storage is not configured');
    }
    this.client = new S3Client({
      endpoint: this.config.get<string>('MINIO_ENDPOINT') || 'http://localhost:9000',
      region: 'us-east-1',
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
    });
    return this.client;
  }

  private getBucket(): string {
    return this.config.get<string>('MINIO_BUCKET') || 'readsphere';
  }

  private async ensureBucket(client: S3Client, bucket: string): Promise<void> {
    try {
      await client.send(new HeadBucketCommand({ Bucket: bucket }));
    } catch (error) {
      const response = error as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (response.name !== 'NotFound' && response.$metadata?.httpStatusCode !== 404) {
        throw error;
      }
      await client.send(new CreateBucketCommand({ Bucket: bucket }));
    }
  }

  private getFormat(filename: string): BookFormat {
    const extension = extname(filename).toLowerCase();
    if (extension === '.pdf') return 'PDF';
    if (extension === '.epub') return 'EPUB';
    throw new BadRequestException('Only PDF and EPUB files are supported');
  }

  private validateFileSignature(buffer: Buffer, format: BookFormat): void {
    const isPdf = format === 'PDF' && buffer.subarray(0, 5).toString() === '%PDF-';
    const hasZipHeader = buffer[0] === 0x50 && buffer[1] === 0x4b;
    if (!isPdf && !(format === 'EPUB' && hasZipHeader)) {
      throw new BadRequestException(`The uploaded file is not a valid ${format} file`);
    }
  }
}
