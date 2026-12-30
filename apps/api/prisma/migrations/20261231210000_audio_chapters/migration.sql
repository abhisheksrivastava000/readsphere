-- Chapter start times for stored book narration.
ALTER TABLE "AudioJob" ADD COLUMN "chapters" JSONB;
