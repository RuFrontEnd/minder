import axios from "axios";
import * as Types from "@/types/apis/attachment";
import { saveUploadSession } from "@/utils/uploadSession";

const createUploadSession = async (payload: Types.CreateUploadSessionRequest) => {
  const response = await axios.post<Types.UploadSessionResponse>("/attachments/uploads", payload);
  await saveUploadSession({ ...response.data, uploadedParts: [], stepId: payload.stepId });
  return response;
};
const getAttachments = (stepId: string) =>
  axios.get<Types.AttachmentResponse[]>(`/attachments/steps/${stepId}`);
const getAttachmentDownloadUrl = (attachmentId: string) =>
  axios.get<Types.AttachmentDownloadUrlResponse>(`/attachments/${attachmentId}/download-url`);
const deleteAttachment = (attachmentId: string) =>
  axios.delete(`/attachments/${attachmentId}`);
const getPartUploadUrl = (uploadId: string, partNumber: number) =>
  axios.get<Types.PartUploadUrlResponse>(`/attachments/uploads/${uploadId}/parts/${partNumber}/url`);
const getUploadProgress = (uploadId: string) =>
  axios.get<Types.UploadProgressResponse>(`/attachments/uploads/${uploadId}`);
const completeUpload = (uploadId: string, parts: Types.UploadedPart[]) =>
  axios.post(`/attachments/uploads/${uploadId}/complete`, { parts });
const cancelUpload = (uploadId: string) => axios.post(`/attachments/uploads/${uploadId}/cancel`);
export { cancelUpload, completeUpload, createUploadSession, deleteAttachment, getAttachmentDownloadUrl, getAttachments, getPartUploadUrl, getUploadProgress };
