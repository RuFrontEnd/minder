import axios from "axios";

export type Message = {
  id: string;
  stepId: string;
  memberId: string;
  content: string;
  comment?: string;
  createdAt: string;
  updatedAt: string;
};

export const getMessages = (stepId: string) =>
  axios.get<Message[]>(`/steps/${stepId}/messages`);

export const createMessage = (
  stepId: string,
  payload: { content: string; comment?: string }
) => axios.post<Message>(`/steps/${stepId}/messages`, payload);

export const updateMessage = (
  stepId: string,
  messageId: string,
  payload: { content: string; comment?: string }
) => axios.put<Message>(`/steps/${stepId}/messages/${messageId}`, payload);

export const deleteMessage = (stepId: string, messageId: string) =>
  axios.delete<void>(`/steps/${stepId}/messages/${messageId}`);
