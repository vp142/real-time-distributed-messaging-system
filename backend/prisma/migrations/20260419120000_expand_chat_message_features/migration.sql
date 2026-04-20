DO $$
BEGIN
  CREATE TYPE "MessageStatus" AS ENUM ('PENDING', 'SENT', 'FAILED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE "ChatMemberRole" AS ENUM ('OWNER', 'MEMBER');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "ChatMember"
ADD COLUMN IF NOT EXISTS "role" "ChatMemberRole" NOT NULL DEFAULT 'MEMBER';

UPDATE "ChatMember" AS "member"
SET "role" = 'OWNER'
FROM "Chat" AS "chat"
WHERE "member"."chatId" = "chat"."id"
  AND "member"."userId" = "chat"."createdBy";

ALTER TABLE "Message"
ADD COLUMN IF NOT EXISTS "status" "MessageStatus" NOT NULL DEFAULT 'SENT';

ALTER TABLE "Message"
ADD COLUMN IF NOT EXISTS "clientMessageId" TEXT;

ALTER TABLE "Message"
ADD COLUMN IF NOT EXISTS "replyToId" TEXT;

ALTER TABLE "Message"
ADD COLUMN IF NOT EXISTS "editedAt" TIMESTAMP(3);

ALTER TABLE "Message"
ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);

ALTER TABLE "Message"
ADD COLUMN IF NOT EXISTS "deletedById" TEXT;

ALTER TABLE "Message"
ALTER COLUMN "content" SET DEFAULT '';

CREATE TABLE IF NOT EXISTS "MessageAttachment" (
  "id" TEXT NOT NULL,
  "messageId" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "originalName" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "url" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "MessageAttachment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "MessageReceipt" (
  "id" TEXT NOT NULL,
  "messageId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "deliveredAt" TIMESTAMP(3),
  "readAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "MessageReceipt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "Message_clientMessageId_key" ON "Message"("clientMessageId");
CREATE INDEX IF NOT EXISTS "Message_chatId_createdAt_id_idx" ON "Message"("chatId", "createdAt", "id");
CREATE INDEX IF NOT EXISTS "MessageAttachment_messageId_idx" ON "MessageAttachment"("messageId");
CREATE UNIQUE INDEX IF NOT EXISTS "MessageReceipt_messageId_userId_key" ON "MessageReceipt"("messageId", "userId");
CREATE INDEX IF NOT EXISTS "MessageReceipt_userId_readAt_idx" ON "MessageReceipt"("userId", "readAt");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.table_constraints
    WHERE constraint_name = 'Message_replyToId_fkey'
  ) THEN
    ALTER TABLE "Message"
    ADD CONSTRAINT "Message_replyToId_fkey"
    FOREIGN KEY ("replyToId") REFERENCES "Message"("id")
    ON DELETE SET NULL
    ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.table_constraints
    WHERE constraint_name = 'Message_deletedById_fkey'
  ) THEN
    ALTER TABLE "Message"
    ADD CONSTRAINT "Message_deletedById_fkey"
    FOREIGN KEY ("deletedById") REFERENCES "User"("id")
    ON DELETE SET NULL
    ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.table_constraints
    WHERE constraint_name = 'MessageAttachment_messageId_fkey'
  ) THEN
    ALTER TABLE "MessageAttachment"
    ADD CONSTRAINT "MessageAttachment_messageId_fkey"
    FOREIGN KEY ("messageId") REFERENCES "Message"("id")
    ON DELETE CASCADE
    ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.table_constraints
    WHERE constraint_name = 'MessageReceipt_messageId_fkey'
  ) THEN
    ALTER TABLE "MessageReceipt"
    ADD CONSTRAINT "MessageReceipt_messageId_fkey"
    FOREIGN KEY ("messageId") REFERENCES "Message"("id")
    ON DELETE CASCADE
    ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.table_constraints
    WHERE constraint_name = 'MessageReceipt_userId_fkey'
  ) THEN
    ALTER TABLE "MessageReceipt"
    ADD CONSTRAINT "MessageReceipt_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE CASCADE
    ON UPDATE CASCADE;
  END IF;
END $$;

INSERT INTO "MessageReceipt" (
  "id",
  "messageId",
  "userId",
  "deliveredAt",
  "createdAt",
  "updatedAt"
)
SELECT
  CONCAT('receipt-', "message"."id", '-', "member"."userId"),
  "message"."id",
  "member"."userId",
  "message"."createdAt",
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "Message" AS "message"
JOIN "ChatMember" AS "member"
  ON "member"."chatId" = "message"."chatId"
  AND "member"."userId" <> "message"."senderId"
WHERE NOT EXISTS (
  SELECT 1
  FROM "MessageReceipt" AS "receipt"
  WHERE "receipt"."messageId" = "message"."id"
    AND "receipt"."userId" = "member"."userId"
);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_name = 'Message'
      AND column_name = 'readAt'
  ) THEN
    EXECUTE '
      UPDATE "MessageReceipt" AS "receipt"
      SET "readAt" = "message"."readAt"
      FROM "Message" AS "message"
      WHERE "receipt"."messageId" = "message"."id"
        AND "message"."readAt" IS NOT NULL
    ';

    EXECUTE 'ALTER TABLE "Message" DROP COLUMN "readAt"';
  END IF;
END $$;
