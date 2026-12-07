type CreateUploadSessionRequest = {
  stepId: string;
  fileName: string;
  contentType: string;
  fileSize: number;
  contentHash: string;
};
type AttachmentResponse = {
  id: string;
  stepId: string | null;
  fileName: string;
  contentType: string;
  fileSize: number;
  status: string;
  createdAt: string;
  downloadUrl: string;
};
type UploadedPart = { partNumber: number; etag: string };
type UploadSessionResponse = {
  uploadId: string; attachmentId: string; fileName: string; contentType: string;
  fileSize: number; contentHash: string; chunkSize: number; totalChunks: number;
  status: string; expiresAt: string;
};
type UploadSessionCache = UploadSessionResponse & {
  uploadedParts: UploadedPart[];
  stepId?: string;
  file?: File;
};
type PartUploadUrlResponse = { partNumber: number; url: string };
type AttachmentDownloadUrlResponse = { url: string };
type UploadProgressResponse = {
  uploadId: string; status: string; totalChunks: number;
  uploadedParts: UploadedPart[]; missingParts: number[];
};
export type { AttachmentResponse, AttachmentDownloadUrlResponse, CreateUploadSessionRequest, UploadedPart, UploadSessionCache, UploadSessionResponse, PartUploadUrlResponse, UploadProgressResponse };
