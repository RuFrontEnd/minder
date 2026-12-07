import * as api from "@/apis/attachment";
import * as Types from "@/types/apis/attachment";
import { getUploadSession, removeUploadSession, saveUploadSession } from "./index";

type UploadOptions = {
  maxRetries?: number;
  retryDelayMs?: number;
  onProgress?: (uploadedParts: number, totalParts: number) => void;
};
const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

const uploadPart = async (file: File, session: Types.UploadSessionCache, partNumber: number, options: UploadOptions = {}) => {
  if (partNumber < 1 || partNumber > session.totalChunks) throw new Error("Invalid part number.");
  const chunk = file.slice((partNumber - 1) * session.chunkSize, Math.min(partNumber * session.chunkSize, file.size));
  const maxRetries = options.maxRetries ?? 3;
  let lastError: Error | undefined;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const { data } = await api.getPartUploadUrl(session.uploadId, partNumber);
      const response = await fetch(data.url, { method: "PUT", body: chunk });
      if (!response.ok) throw new Error(`Part ${partNumber} returned ${response.status}.`);
      const etag = response.headers.get("ETag");
      if (!etag) throw new Error(`Part ${partNumber} response did not include ETag.`);
      const current = (await getUploadSession(session.uploadId)) ?? session;
      await saveUploadSession({
        ...current,
        uploadedParts: [...current.uploadedParts.filter((p) => p.partNumber !== partNumber), { partNumber, etag }]
          .sort((a, b) => a.partNumber - b.partNumber),
      });
      return { partNumber, etag };
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      if (attempt < maxRetries) await wait((options.retryDelayMs ?? 500) * 2 ** attempt);
    }
  }
  throw new Error(`Part ${partNumber} failed after ${maxRetries + 1} attempts: ${lastError?.message}`);
};

const resumeUpload = async (file: File, uploadId: string, options: UploadOptions = {}) => {
  const cached = await getUploadSession(uploadId);
  if (!cached) throw new Error("Upload session was not found in IndexedDB.");
  const progress = (await api.getUploadProgress(uploadId)).data;
  const metadata = await import("@/utils/file").then((utils) => utils.getFileMetadata(file));
  if (metadata.fileSize !== cached.fileSize || metadata.contentHash !== cached.contentHash) throw new Error("Selected file does not match upload session.");
  const session = { ...cached, uploadedParts: progress.uploadedParts };
  await saveUploadSession(session);
  options.onProgress?.(progress.uploadedParts.length, session.totalChunks);
  for (const partNumber of progress.missingParts) {
    await uploadPart(file, session, partNumber, options);
    options.onProgress?.(
      ((await getUploadSession(uploadId)) ?? session).uploadedParts.length,
      session.totalChunks
    );
  }
  const latest = (await getUploadSession(uploadId)) ?? session;
  await api.completeUpload(uploadId, latest.uploadedParts);
  await removeUploadSession(uploadId);
};

export type { UploadOptions };
export { resumeUpload, uploadPart };
