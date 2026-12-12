"use client";
import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  ChangeEventHandler,
} from "react";
import axios from "axios";
import SidePanel from "@/components/sidePanel";
import CloseButton from "@/components/closeButton";
import Modal from "@/components/modal";
import { Menu } from "@/components/menu";
import Portal from "@/components/portal";
import Button from "@/components/button";
import Input from "@/components/input";
import Textarea from "@/components/textarea";
import Avatar from "@/components/avatar";
import MemberSelect from "@/components/memberSelect";
import Icon from "@/components/icon";
import IconButton from "@/components/iconButton";
import {
  Check,
  ChevronDown,
  Circle,
  Download,
  FileText,
  Paperclip,
  Pencil,
  Plus,
  Send,
  Trash2,
  UserRound,
} from "lucide-react";
import { tailwindColors } from "@/variables/colors";
import {
  getMessages,
  createMessage,
  updateMessage,
  deleteMessage,
} from "@/apis/message";
import { getTasks, createTask, updateTask, deleteTask } from "@/apis/task";
import { cancelUpload, createUploadSession, deleteAttachment, getAttachmentDownloadUrl, getAttachments } from "@/apis/attachment";
import { getFileMetadata } from "@/utils/file";
import { getUploadSession, listUploadSessions, removeUploadSession, saveUploadSession } from "@/utils/uploadSession";
import { resumeUpload } from "@/utils/uploadSession/upload";
import type * as AttachmentApiTypes from "@/types/apis/attachment";
import type { StepCreator } from "@/utils/stepCreator";
import { getAvatarInitials } from "@/lib/utils";
import styles from "./index.module.css";

import * as IconTypes from "@/types/components/icon";
import * as SidePanelTypes from "@/types/components/sidePanel";
import * as IndivisaulSidePanelTypes from "@/types/sections/id/indivisualSidePanel";
import * as CommonTypes from "@/types/common";

const authorOptions = [
  {
    label: "John Mason",
    value: "john-mason",
    logo: "https://i.pravatar.cc/300?u=iu",
  },
  {
    label: "Melissa Jones",
    value: "melissa-jones",
    logo: "https://i.pravatar.cc/300?u=po",
  },
  {
    label: "Alex Wang",
    value: "alex-wang",
    logo: "https://i.pravatar.cc/300?u=alex",
  },
  {
    label: "Cindy Chen",
    value: "cindy-chen",
    logo: "https://i.pravatar.cc/300?u=cindy",
  },
];

type MessageItem = {
  id: string;
  text: string;
  createdAt: number;
  comment?: string;
};

type TaskItem = {
  id: string;
  title: string;
  completed: boolean;
  owner?: string;
};

type AttachmentItem = {
  id: string;
  file?: File;
  fileName: string;
  fileSize: number;
  contentType: string;
  previewUrl?: string;
  uploadId?: string;
  serverAttachmentId?: string;
  uploadStatus: "uploading" | "completed" | "failed";
  uploadProgress?: number;
  uploadError?: string;
  isDownloading?: boolean;
  downloadError?: string;
};

const formatFileSize = (size: number) => {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
};

const getMessageTimeLabel = (createdAt?: number) => {
  if (!createdAt) return "Just now";
  const minutes = Math.max(0, Math.floor((Date.now() - createdAt) / 60000));
  return minutes === 0 ? "Just now" : `${minutes} minutes ago`;
};

export default function IndivisualSidePanel(
  props: IndivisaulSidePanelTypes.Props
) {
  const [editingField, setEditingField] = useState<
    "title" | "description" | "ac" | null
  >(null);
  const [editingTitle, setEditingTitle] = useState<null | string>(null);
  const [editingDescription, setEditingDescription] = useState<null | string>(
    null
  );
  const [editingAc, setEditingAc] = useState("");
  const [stepDetailsSaveError, setStepDetailsSaveError] = useState("");
  const [asigneeValues, setAsigneeValues] = useState<string[]>([]);
  const creator = useMemo<StepCreator | null>(() => {
    const creatorId = (
      props.indivisual as (CommonTypes.Step & { creatorId?: string }) | null
    )?.creatorId;
    const member = props.projectMembers.find(
      (projectMember) => projectMember.userId === creatorId
    );
    if (!member) return null;

    return {
      name:
        `${member.firstName} ${member.lastName}`.trim() || member.email,
      avatarUrl: member.avatarUrl || undefined,
      avatarColor: member.avatarColor,
      avatarBackgroundColor: member.avatarBackgroundColor,
    };
  }, [props.indivisual, props.projectMembers]);
  const [messageText, setMessageText] = useState("");
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editingMessageText, setEditingMessageText] = useState("");
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [taskText, setTaskText] = useState("");
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editingTaskTitle, setEditingTaskTitle] = useState("");
  const [attachmentsByStep, setAttachmentsByStep] = useState<
    Record<string, AttachmentItem[]>
  >({});
  const [previewedAttachment, setPreviewedAttachment] =
    useState<AttachmentItem | null>(null);
  const [attachmentToDelete, setAttachmentToDelete] = useState<{
    stepId: string;
    attachment: AttachmentItem;
  } | null>(null);
  const [isDeletingAttachment, setIsDeletingAttachment] = useState(false);
  const [attachmentDeleteError, setAttachmentDeleteError] = useState("");
  const attachmentInputRef = useRef<HTMLInputElement>(null);
  const attachmentPreviewUrlsRef = useRef(new Set<string>());
  const attachmentDownloadFramesRef = useRef(new Set<HTMLIFrameElement>());
  const restoredUploadIdsRef = useRef(new Set<string>());
  const attachmentVersionsRef = useRef<Record<string, number>>({});
  const isMountedRef = useRef(true);

  useEffect(() => {
    const stepId = props.indivisual?.id;
    if (!stepId) return;

    let cancelled = false;
    const version = attachmentVersionsRef.current[stepId] || 0;
    void getAttachments(stepId)
      .then(({ data }) => {
        if (cancelled || (attachmentVersionsRef.current[stepId] || 0) !== version) return;
        setAttachmentsByStep((current) => ({
          ...current,
          [stepId]: [
            ...(current[stepId] || []).filter(
              (attachment) => attachment.uploadStatus !== "completed"
            ),
            ...data.map((attachment: AttachmentApiTypes.AttachmentResponse) => ({
              ...attachment,
              serverAttachmentId: attachment.id,
              previewUrl: attachment.contentType.startsWith("image/")
                ? attachment.downloadUrl
                : undefined,
              uploadStatus: "completed" as const,
              uploadProgress: 100,
            })),
          ],
        }));
      })
      .catch((error) => {
        console.error("Failed to load attachments:", error);
      });

    return () => {
      cancelled = true;
    };
  }, [props.indivisual?.id]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      attachmentPreviewUrlsRef.current.forEach((url) =>
        URL.revokeObjectURL(url)
      );
      attachmentPreviewUrlsRef.current.clear();
      attachmentDownloadFramesRef.current.forEach((frame) => frame.remove());
      attachmentDownloadFramesRef.current.clear();
    };
  }, []);

  const dependencies = useMemo(
    () =>
      props.indivisual
        ? props.curves
            .filter((curve) => curve.to.shape.id === props.indivisual?.id)
            .map((curve) => curve.from.shape)
        : [],
    [props.curves, props.indivisual?.id]
  );

  const selectedAsignee = authorOptions.find(
    (option) => option.value === (asigneeValues[0] || "")
  );
  const attachments = props.indivisual
    ? attachmentsByStep[props.indivisual.id] || []
    : [];

  const closeEditing = () => {
    setEditingField(null);
    setEditingTitle(props.indivisual?.title || null);
    setEditingDescription((props.indivisual as any)?.description || null);
    setEditingAc(props.indivisual?.ac || "");
    setStepDetailsSaveError("");
    setAsigneeValues(
      (props.indivisual as any)?.asignee
        ? [(props.indivisual as any).asignee]
        : props.currentUserId
          ? [props.currentUserId]
          : []
    );
  };

  const onClickSidePanelSwitch: SidePanelTypes.Props["onClickSwitch"] = (e) => {
    props.setIsIndivisualSidePanelOpen((open) => !open);
  };

  const onClickEditIcon = (field: "title" | "description" | "ac") => {
    if (!props.indivisual) return false;
    setStepDetailsSaveError("");
    setEditingField(field);
    setEditingTitle(props.indivisual?.title);
    setEditingDescription((props.indivisual as any)?.description || null);
    setEditingAc(props.indivisual?.ac || "");
    setAsigneeValues(
      (props.indivisual as any)?.asignee
        ? [(props.indivisual as any).asignee]
        : props.currentUserId
          ? [props.currentUserId]
          : []
    );
  };

  const onClickCancelButton = () => {
    closeEditing();
  };

  const onClickSaveEditingButton = async () => {
    if (!props.indivisual || !editingField) return;

    setStepDetailsSaveError("");
    const details = {
      title:
        editingField === "title"
          ? editingTitle?.trim() || props.indivisual.title
          : props.indivisual.title,
      description:
        editingField === "description"
          ? editingDescription || ""
          : props.indivisual.description || "",
      ac: editingField === "ac" ? editingAc : props.indivisual.ac || "",
    };

    try {
      await props.onSaveStepDetails(props.indivisual.id, details);
      setEditingField(null);
      props.terminateDataChecking();
    } catch (error) {
      console.error("Failed to save step details:", error);
      setStepDetailsSaveError("Unable to save step details. Please try again.");
    }
  };

  const onChangeTitle: ChangeEventHandler<HTMLInputElement> = (e) => {
    setEditingTitle(e.target.value);
  };

  useEffect(() => {
    if (!props.indivisual) return;

    setAsigneeValues(
      (props.indivisual as CommonTypes.Step & {
        asignee?: string;
        owner?: string;
      }).asignee ||
        (props.indivisual as CommonTypes.Step & { owner?: string }).owner
        ? [
            (props.indivisual as CommonTypes.Step & {
              asignee?: string;
              owner?: string;
            }).asignee ||
              (props.indivisual as CommonTypes.Step & { owner?: string }).owner ||
              "",
          ]
        : props.currentUserId
          ? [props.currentUserId]
          : []
    );
  }, [props.indivisual]);

  useEffect(() => {
    if (!props.indivisual) {
      setMessages([]);
      setTasks([]);
      return;
    }

    if (!props.projectId) return;
    void Promise.all([
      getMessages(props.indivisual.id),
      getTasks(props.indivisual.id),
    ])
      .then(([messageResponse, taskResponse]) => {
        setMessages(
          messageResponse.data.map((message) => ({
            id: message.id,
            text: message.content,
            createdAt: Date.parse(message.createdAt),
            comment: message.comment,
          }))
        );
        setTasks(
          taskResponse.data.map((task) => ({
            id: task.id,
            title: task.title,
            completed: task.completed,
            owner: task.ownerId,
          }))
        );
      })
      .catch((error) => {
        console.error("Failed to load step messages or tasks:", error);
        setMessages([]);
        setTasks([]);
      });
  }, [props.indivisual?.id, props.projectId]);

  useEffect(() => {
    setEditingMessageId(null);
    setEditingMessageText("");
  }, [props.indivisual?.id]);

  useEffect(() => {
    const event = props.latestProjectEvent;
    const stepId = props.indivisual?.id;
    if (!event || !stepId || !event.data || typeof event.data !== "object") {
      return;
    }

    const data = event.data as Record<string, unknown>;
    if (String(data.stepId || "") !== stepId) return;

    if (
      event.eventType === "task.created" ||
      event.eventType === "task.updated"
    ) {
      const task = {
        id: String(data.id || ""),
        title: String(data.title || ""),
        completed: Boolean(data.completed),
        owner: String(data.ownerId || ""),
      };
      if (!task.id) return;

      setTasks((current) =>
        event.eventType === "task.created"
          ? current.some((item) => item.id === task.id)
            ? current
            : [...current, task]
          : current.map((item) => (item.id === task.id ? task : item))
      );
      return;
    }

    if (event.eventType === "task.deleted") {
      const taskId = String(data.taskId || "");
      if (taskId) {
        setTasks((current) => current.filter((task) => task.id !== taskId));
      }
      return;
    }

    if (
      event.eventType === "message.created" ||
      event.eventType === "message.updated"
    ) {
      const message = {
        id: String(data.id || ""),
        text: String(data.content || ""),
        createdAt: Date.parse(String(data.createdAt || "")),
        comment:
          typeof data.comment === "string" ? data.comment : undefined,
      };
      if (!message.id) return;

      setMessages((current) =>
        event.eventType === "message.created"
          ? current.some((item) => item.id === message.id)
            ? current
            : [message, ...current]
          : current.map((item) => (item.id === message.id ? message : item))
      );
      return;
    }

    if (event.eventType === "message.deleted") {
      const messageId = String(data.messageId || "");
      if (messageId) {
        setMessages((current) =>
          current.filter((message) => message.id !== messageId)
        );
      }
    }
  }, [props.indivisual?.id, props.latestProjectEvent]);

  useEffect(() => {
    setEditingTaskId(null);
    setEditingTaskTitle("");
  }, [props.indivisual?.id]);

  const onSubmitTask = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const title = taskText.trim();
    if (!title || !props.indivisual || !props.currentUserId) return;
    try {
      const response = await createTask(props.indivisual.id, {
        title,
        completed: false,
        ownerId: props.currentUserId,
      });
      setTasks((current) => [
        ...current,
        {
          id: response.data.id,
          title: response.data.title,
          completed: response.data.completed,
          owner: response.data.ownerId,
        },
      ]);
      setTaskText("");
    } catch (error) {
      console.error("Failed to create task:", error);
    }
  };

  const onToggleTask = async (taskId: string) => {
    const task = tasks.find((item) => item.id === taskId);
    if (!task || !props.indivisual || !props.currentUserId) return;
    try {
      const response = await updateTask(props.indivisual.id, taskId, {
        title: task.title,
        completed: !task.completed,
        ownerId: task.owner || props.currentUserId,
      });
      setTasks((current) =>
        current.map((item) =>
          item.id === taskId
            ? { ...item, completed: response.data.completed }
            : item
        )
      );
    } catch (error) {
      console.error("Failed to update task:", error);
    }
  };

  const onChangeTaskOwner = async (taskId: string, owner?: string) => {
    const task = tasks.find((item) => item.id === taskId);
    if (!task || !props.indivisual || !props.currentUserId) return;
    try {
      const response = await updateTask(props.indivisual.id, taskId, {
        title: task.title,
        completed: task.completed,
        ownerId: owner || props.currentUserId,
      });
      setTasks((current) =>
        current.map((item) =>
          item.id === taskId ? { ...item, owner: response.data.ownerId } : item
        )
      );
    } catch (error) {
      console.error("Failed to update task owner:", error);
    }
  };

  const onStartTaskEditing = (task: TaskItem) => {
    setEditingTaskId(task.id);
    setEditingTaskTitle(task.title);
  };

  const onCancelTaskEditing = () => {
    setEditingTaskId(null);
    setEditingTaskTitle("");
  };

  const onSaveTaskEditing = async (taskId: string) => {
    const task = tasks.find((item) => item.id === taskId);
    const title = editingTaskTitle.trim();
    if (!task || !props.indivisual || !props.currentUserId || !title) return;

    try {
      const response = await updateTask(props.indivisual.id, taskId, {
        title,
        completed: task.completed,
        ownerId: task.owner || props.currentUserId,
      });
      setTasks((current) =>
        current.map((item) =>
          item.id === taskId ? { ...item, title: response.data.title } : item
        )
      );
      onCancelTaskEditing();
    } catch (error) {
      console.error("Failed to edit task:", error);
    }
  };

  const onDeleteTask = async (taskId: string) => {
    if (!props.indivisual) return;

    try {
      await deleteTask(props.indivisual.id, taskId);
      setTasks((current) => current.filter((task) => task.id !== taskId));
    } catch (error) {
      console.error("Failed to delete task:", error);
    }
  };

  const updateAttachment = (
    stepId: string,
    attachmentId: string,
    update: Partial<AttachmentItem>
  ) => {
    setAttachmentsByStep((current) => ({
      ...current,
      [stepId]: (current[stepId] || []).map((attachment) =>
        attachment.id === attachmentId ? { ...attachment, ...update } : attachment
      ),
    }));
  };

  const uploadAttachment = async (
    stepId: string,
    attachment: AttachmentItem
  ) => {
    try {
      let uploadId = attachment.uploadId;
      if (!uploadId) {
        if (!attachment.file) throw new Error("The original file is unavailable.");
        const metadata = await getFileMetadata(attachment.file);
        const { data: session } = await createUploadSession({
          ...metadata,
          stepId,
        });
        uploadId = session.uploadId;
        const cached = await getUploadSession(uploadId);
        if (cached) {
          await saveUploadSession({ ...cached, stepId, file: attachment.file });
        }
        updateAttachment(stepId, attachment.id, {
          uploadId,
          serverAttachmentId: session.attachmentId,
        });
      }

      if (!attachment.file) throw new Error("The original file is unavailable.");
      await resumeUpload(attachment.file, uploadId, {
        onProgress: (uploadedParts, totalParts) => {
          updateAttachment(stepId, attachment.id, {
            uploadProgress: totalParts ? (uploadedParts / totalParts) * 100 : 0,
          });
        },
      });
      updateAttachment(stepId, attachment.id, {
        uploadStatus: "completed",
        uploadProgress: 100,
        uploadError: undefined,
      });
    } catch (error) {
      updateAttachment(stepId, attachment.id, {
        uploadStatus: "failed",
        uploadError:
          error instanceof Error ? error.message : "Upload failed.",
      });
    }
  };

  useEffect(() => {
    const stepId = props.indivisual?.id;
    if (!stepId) return;

    let cancelled = false;
    void listUploadSessions()
      .then((sessions) => {
        if (cancelled) return;
        const pending = sessions.filter(
          (session) => session.stepId === stepId && session.file
        );
        pending.forEach((session) => {
          if (restoredUploadIdsRef.current.has(session.uploadId)) return;
          restoredUploadIdsRef.current.add(session.uploadId);
          const localId = `upload-${session.uploadId}`;
          const previewUrl = session.file?.type.startsWith("image/")
            ? URL.createObjectURL(session.file)
            : undefined;
          if (previewUrl) attachmentPreviewUrlsRef.current.add(previewUrl);
          const progress = session.totalChunks
            ? (session.uploadedParts.length / session.totalChunks) * 100
            : 0;
          const attachment: AttachmentItem = {
            id: localId,
            file: session.file,
            fileName: session.fileName,
            fileSize: session.fileSize,
            contentType: session.contentType,
            previewUrl,
            uploadId: session.uploadId,
            serverAttachmentId: session.attachmentId,
            uploadStatus: "uploading",
            uploadProgress: progress,
          };
          setAttachmentsByStep((current) => ({
            ...current,
            [stepId]: [
              ...(current[stepId] || []).filter(
                (item) => item.uploadId !== session.uploadId
              ),
              attachment,
            ],
          }));
          void uploadAttachment(stepId, attachment);
        });
      })
      .catch((error) => {
        console.error("Failed to restore upload sessions:", error);
      });

    return () => {
      cancelled = true;
    };
  }, [props.indivisual?.id]);

  const onChangeAttachments: ChangeEventHandler<HTMLInputElement> = (event) => {
    const stepId = props.indivisual?.id;
    const files = Array.from(event.currentTarget.files || []);
    if (!stepId || files.length === 0) return;

    const newAttachments = files.map((file): AttachmentItem => {
      if (!file.type.startsWith("image/")) {
        return {
          id: `${Date.now()}-${Math.random()}`,
          file,
          fileName: file.name,
          fileSize: file.size,
          contentType: file.type,
          uploadStatus: "uploading",
        };
      }

      const previewUrl = URL.createObjectURL(file);
      attachmentPreviewUrlsRef.current.add(previewUrl);
      return {
        id: `${Date.now()}-${Math.random()}`,
        file,
        fileName: file.name,
        fileSize: file.size,
        contentType: file.type,
        previewUrl,
        uploadStatus: "uploading",
      };
    });

    setAttachmentsByStep((current) => ({
      ...current,
      [stepId]: [...(current[stepId] || []), ...newAttachments],
    }));
    newAttachments.forEach((attachment) => {
      void uploadAttachment(stepId, attachment);
    });
    event.currentTarget.value = "";
  };

  const onRetryAttachment = (attachment: AttachmentItem) => {
    const stepId = props.indivisual?.id;
    if (!stepId) return;

    updateAttachment(stepId, attachment.id, {
      uploadStatus: "uploading",
      uploadError: undefined,
    });
    void uploadAttachment(stepId, attachment);
  };

  const onDownloadAttachment = async (attachment: AttachmentItem) => {
    const stepId = props.indivisual?.id;
    if (!stepId) return;

    if (!attachment.serverAttachmentId) {
      updateAttachment(stepId, attachment.id, {
        downloadError: "The uploaded attachment ID is unavailable.",
      });
      return;
    }

    updateAttachment(stepId, attachment.id, {
      isDownloading: true,
      downloadError: undefined,
    });
    try {
      const { data } = await getAttachmentDownloadUrl(attachment.serverAttachmentId);
      if (!isMountedRef.current) return;

      const frame = document.createElement("iframe");
      frame.hidden = true;
      frame.title = `Download ${attachment.fileName}`;
      // A file download does not navigate the frame; a loaded page indicates an error.
      frame.onload = () => {
        attachmentDownloadFramesRef.current.delete(frame);
        frame.remove();
        updateAttachment(stepId, attachment.id, {
          downloadError: "Download failed. Please try again.",
        });
      };
      frame.src = data.url;
      attachmentDownloadFramesRef.current.add(frame);
      document.body.appendChild(frame);
    } catch (error) {
      console.error("Failed to download attachment:", error);
      updateAttachment(stepId, attachment.id, {
        downloadError: "Download failed. Please try again.",
      });
    } finally {
      updateAttachment(stepId, attachment.id, { isDownloading: false });
    }
  };

  const onRemoveAttachment = (attachment: AttachmentItem) => {
    const stepId = props.indivisual?.id;
    if (!stepId) return;
    setAttachmentDeleteError("");
    setAttachmentToDelete({ stepId, attachment });
  };

  const onConfirmRemoveAttachment = async () => {
    if (!attachmentToDelete || isDeletingAttachment) return;
    const { stepId, attachment } = attachmentToDelete;
    setIsDeletingAttachment(true);
    setAttachmentDeleteError("");
    try {
      if (attachment.uploadStatus === "completed") {
        if (!attachment.serverAttachmentId) {
          throw new Error("The uploaded attachment ID is unavailable.");
        }
        await deleteAttachment(attachment.serverAttachmentId);
      } else if (attachment.uploadId) {
        try {
          await cancelUpload(attachment.uploadId);
        } catch (error) {
          if (!axios.isAxiosError(error) || error.response?.status !== 404 ||
              !attachment.serverAttachmentId) throw error;
          const { data } = await getAttachments(stepId);
          if (!data.some((item) => item.id === attachment.serverAttachmentId)) throw error;
          await deleteAttachment(attachment.serverAttachmentId);
        }
        await removeUploadSession(attachment.uploadId);
      }

      attachmentVersionsRef.current[stepId] =
        (attachmentVersionsRef.current[stepId] || 0) + 1;
      if (previewedAttachment?.id === attachment.id) {
        setPreviewedAttachment(null);
      }
      if (attachment.previewUrl && attachmentPreviewUrlsRef.current.has(attachment.previewUrl)) {
        URL.revokeObjectURL(attachment.previewUrl);
        attachmentPreviewUrlsRef.current.delete(attachment.previewUrl);
      }
      setAttachmentsByStep((current) => ({
        ...current,
        [stepId]: (current[stepId] || []).filter((item) => item.id !== attachment.id),
      }));
      setAttachmentToDelete(null);
    } catch (error) {
      console.error("Failed to delete attachment:", error);
      setAttachmentDeleteError("Unable to delete this attachment. Please try again.");
    } finally {
      setIsDeletingAttachment(false);
    }
  };

  const addMessage = async (text: string, comment?: string) => {
    if (!props.indivisual) return;
    try {
      const response = await createMessage(props.indivisual.id, {
        content: text,
        comment,
      });
      setMessages((current) => [
        {
          id: response.data.id,
          text: response.data.content,
          createdAt: Date.parse(response.data.createdAt),
          comment: response.data.comment,
        },
        ...current,
      ]);
    } catch (error) {
      console.error("Failed to create step message:", error);
    }
  };

  const onStartMessageEditing = (message: MessageItem) => {
    setEditingMessageId(message.id);
    setEditingMessageText(message.comment || message.text);
  };

  const onCancelMessageEditing = () => {
    setEditingMessageId(null);
    setEditingMessageText("");
  };

  const onSaveMessageEditing = async (messageId: string) => {
    const message = messages.find((item) => item.id === messageId);
    const text = editingMessageText.trim();
    if (!message || !props.indivisual || !text) return;

    try {
      const response = await updateMessage(props.indivisual.id, messageId, {
        content: message.comment ? message.text : text,
        comment: message.comment ? text : undefined,
      });
      setMessages((current) =>
        current.map((item) =>
          item.id === messageId
            ? {
                ...item,
                text: response.data.content,
                comment: response.data.comment,
              }
            : item
        )
      );
      onCancelMessageEditing();
    } catch (error) {
      console.error("Failed to edit step message:", error);
    }
  };

  const onDeleteMessage = async (messageId: string) => {
    if (!props.indivisual) return;

    try {
      await deleteMessage(props.indivisual.id, messageId);
      setMessages((current) =>
        current.filter((message) => message.id !== messageId)
      );
    } catch (error) {
      console.error("Failed to delete step message:", error);
    }
  };

  const onChangeStatus = (status: CommonTypes.StepStatus) => {
    if (!props.indivisual) return;
    const previousStatus = props.stepStatuses[props.indivisual.id] || "Todo";
    if (previousStatus === status) return;
    props.onChangeStepStatus(props.indivisual.id, status);
  };

  const memberOptions = props.projectMembers.map((member) => ({
    label:
      `${member.firstName} ${member.lastName}`.trim() || member.email,
    value: member.userId,
    src: member.avatarUrl || undefined,
    avatarStyle: {
      color: member.avatarColor || "#334155",
      backgroundColor: member.avatarBackgroundColor || "#e5e7eb",
    },
  }));

  const onChangeOwner = async (owner: string) => {
    if (!props.indivisual) return;

    const previousOwner = asigneeValues[0] || "";
    setAsigneeValues(owner ? [owner]     : props.currentUserId
      ? [props.currentUserId]
      : []);
    props.updateShapes(
      props.shapes.map((shape) => {
        if (shape.id === props.indivisual?.id) {
          (shape as CommonTypes.Step & { asignee?: string }).asignee = owner;
        }
        return shape;
      })
    );

    try {
      await props.onSaveStepDetails(props.indivisual.id, {
        ownerId: owner || undefined,
      });
    } catch (error) {
      setAsigneeValues(previousOwner ? [previousOwner] : []);
      setStepDetailsSaveError("Unable to update the step owner.");
      console.error("Failed to update step owner:", error);
    }
  };

  const onSubmitMessage = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const message = messageText.trim();
    if (!message) return;
    void addMessage("You added a message", message);
    setMessageText("");
  };

  return (
    <>
      <SidePanel
        className={styles.sidePanelRoot}
        role={"indivisual"}
        size="sm"
        hideHeader
        footer={false}
        open={props.isIndivisualSidePanelOpen}
        placement="end"
        onCancel={() => {
          props.setIsIndivisualSidePanelOpen(false);
        }}
        title=""
        onClickSwitch={onClickSidePanelSwitch}
      >
        {!props.indivisual ? (
          <div className={styles.noStepSelectedState}>
            <CloseButton
              className={styles.closeStepDetailsButton}
              ariaLabel="Close step details"
              size="sm"
              onClick={() => props.setIsIndivisualSidePanelOpen(false)}
            />
            <div className={styles.noStepSelectedTitle}>No step selected</div>
            <div className={styles.noStepSelectedDescription}>
              Select a step on the canvas to view its details.
            </div>
          </div>
        ) : (
          <div className={styles.stepDetailsContent}>
            <section className={styles.stepOverview}>
              <div className={styles.stepOverviewHeader}>
                <span className={styles.stepIdentifier}>
                  <Circle size={8} fill="currentColor" />
                  ID-{String(props.indivisual.epNumber).padStart(3, "0")}
                </span>
                <Menu.Root positioning={{ placement: "bottom-end" }}>
                  <Menu.Trigger asChild>
                    <button
                      type="button"
                      className={`${styles.stepStatusMenuTrigger} ${
                        styles[
                          `status${(
                            props.stepStatuses[props.indivisual.id] || "Todo"
                          ).replace(" ", "")}`
                        ]
                      }`}
                      aria-label="Step status"
                    >
                      {props.stepStatuses[props.indivisual.id] || "Todo"}
                      <ChevronDown size={12} />
                    </button>
                  </Menu.Trigger>
                  <Portal>
                    <Menu.Positioner>
                      <Menu.Content className={styles.statusMenuContent}>
                        {(
                          [
                            "Todo",
                            "In Progress",
                            "Done",
                          ] as CommonTypes.StepStatus[]
                        ).map((status) => (
                          <Menu.Item
                            key={status}
                            value={status}
                            className={styles.statusMenuItem}
                            onClick={() => onChangeStatus(status)}
                          >
                            {status}
                          </Menu.Item>
                        ))}
                      </Menu.Content>
                    </Menu.Positioner>
                  </Portal>
                </Menu.Root>
                <CloseButton
                  className={styles.closeStepDetailsButton}
                  ariaLabel="Close step details"
                  size="sm"
                  onClick={() => props.setIsIndivisualSidePanelOpen(false)}
                />
              </div>
              <div className={styles.stepTitleField}>
                <div className={styles.detailFieldHeader}>
                  <div className={styles.detailFieldLabel}>
                    Title
                    {editingField === "title" && (
                      <span className={styles.requiredMark}>*</span>
                    )}
                  </div>
                  {!editingField && (
                    <IconButton
                      role="begin_edit_indivisual"
                      ariaLabel="Begin edit indivisual name"
                      size="2xs"
                      variant="outline"
                      style={{
                        border: `1px solid ${tailwindColors.grey["5"]}`,
                      }}
                      icon={
                        <Icon
                          type={IconTypes.Type.pencilSquare}
                          w={12}
                          h={12}
                          stroke={tailwindColors.grey["1"]}
                        />
                      }
                      onClick={() => onClickEditIcon("title")}
                    />
                  )}
                </div>
                <div className={styles.stepTitleContent}>
                  {editingField === "title" ? (
                    <Input
                      role="edit_indivisual_title"
                      name="Title"
                      hideLabel
                      className={styles.stepTitleInput}
                      value={editingTitle || ""}
                      onChange={onChangeTitle}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          void onClickSaveEditingButton();
                        }
                      }}
                    />
                  ) : (
                    <h2 className={styles.stepTitleText}>
                      {props.indivisual?.title || "-"}
                    </h2>
                  )}
                </div>
                {editingField === "title" && (
                  <div
                    className={styles.stepTitleEditActions}
                    role="edit_indivisual"
                  >
                    <Button
                      role="cancel_edit_indivisual"
                      variant="outline"
                      text="Cancel"
                      size="sm"
                      onClick={onClickCancelButton}
                    />
                    <Button
                      role="save_edit_indivisual"
                      text="Save"
                      size="sm"
                      onClick={() => void onClickSaveEditingButton()}
                    />
                  </div>
                )}
                {editingField === "title" && stepDetailsSaveError && (
                  <div className={styles.stepDetailsSaveError} role="alert">
                    {stepDetailsSaveError}
                  </div>
                )}
              </div>
              <div className={styles.stepDescriptionField}>
                <div className={styles.detailFieldHeader}>
                  <div className={styles.detailFieldLabel}>Description</div>
                  {!editingField && (
                    <IconButton
                      role="begin_edit_indivisual_description"
                      ariaLabel="Begin edit indivisual description"
                      size="2xs"
                      variant="outline"
                      style={{
                        border: `1px solid ${tailwindColors.grey["5"]}`,
                      }}
                      icon={
                        <Icon
                          type={IconTypes.Type.pencilSquare}
                          w={12}
                          h={12}
                          stroke={tailwindColors.grey["1"]}
                        />
                      }
                      onClick={() => onClickEditIcon("description")}
                    />
                  )}
                </div>
                {editingField === "description" ? (
                  <Textarea
                    role="edit_indivisual_description"
                    value={editingDescription || ""}
                    onChange={(e) => setEditingDescription(e.target.value)}
                    className={styles.stepDescriptionInput}
                  />
                ) : (
                  <div className={styles.stepDescriptionText}>
                    {(props.indivisual as any)?.description || "-"}
                  </div>
                )}
                {editingField === "description" && (
                  <div className={styles.stepTitleEditActions}>
                    <Button
                      variant="outline"
                      text="Cancel"
                      size="sm"
                      onClick={onClickCancelButton}
                    />
                    <Button
                      text="Save"
                      size="sm"
                      onClick={() => void onClickSaveEditingButton()}
                    />
                  </div>
                )}
                {editingField === "description" && stepDetailsSaveError && (
                  <div className={styles.stepDetailsSaveError} role="alert">
                    {stepDetailsSaveError}
                  </div>
                )}
              </div>
              <div className={styles.stepDescriptionField}>
                <div className={styles.detailFieldHeader}>
                  <div className={styles.detailFieldLabel}>AC</div>
                  {!editingField && (
                    <IconButton
                      role="begin_edit_indivisual_ac"
                      ariaLabel="Begin edit AC"
                      size="2xs"
                      variant="outline"
                      style={{
                        border: `1px solid ${tailwindColors.grey["5"]}`,
                      }}
                      icon={
                        <Icon
                          type={IconTypes.Type.pencilSquare}
                          w={12}
                          h={12}
                          stroke={tailwindColors.grey["1"]}
                        />
                      }
                      onClick={() => onClickEditIcon("ac")}
                    />
                  )}
                </div>
                {editingField === "ac" ? (
                  <Textarea
                    role="edit_indivisual_ac"
                    value={editingAc}
                    onChange={(e) => setEditingAc(e.target.value)}
                    className={styles.stepDescriptionInput}
                  />
                ) : (
                  <div className={styles.stepDescriptionText}>
                    {props.indivisual.ac || "-"}
                  </div>
                )}
                {editingField === "ac" && (
                  <div className={styles.stepTitleEditActions}>
                    <Button
                      variant="outline"
                      text="Cancel"
                      size="sm"
                      onClick={onClickCancelButton}
                    />
                    <Button
                      text="Save"
                      size="sm"
                      onClick={() => void onClickSaveEditingButton()}
                    />
                  </div>
                )}
                {editingField === "ac" && stepDetailsSaveError && (
                  <div className={styles.stepDetailsSaveError} role="alert">
                    {stepDetailsSaveError}
                  </div>
                )}
              </div>
            </section>

            <div className={styles.peopleSummaryGrid}>
              <div className={styles.personSummary}>
                <div className={styles.metadataLabel}>
                  <UserRound size={13} />
                  Owner
                </div>
                <MemberSelect
                  options={memberOptions}
                  value={asigneeValues[0] || ""}
                  onChange={onChangeOwner}
                  showLabel
                  triggerClassName={styles.ownerSelectTrigger}
                  ariaLabel="Select step owner"
                />
              </div>
              <div className={styles.personSummary}>
                <span className={styles.metadataLabel}>
                  <UserRound size={13} />
                  Creator
                </span>
                <div className={styles.personSummaryValue}>
                  {creator ? (
                    <Avatar
                      src={creator.avatarUrl || undefined}
                      fallback={getAvatarInitials(creator.name)}
                      avatarStyle={{
                        color: creator.avatarColor || "#334155",
                        backgroundColor:
                          creator.avatarBackgroundColor || "#e5e7eb",
                      }}
                      size="2xs"
                    />
                  ) : (
                    <span className={styles.placeholderAvatar}>
                      <UserRound size={12} />
                    </span>
                  )}
                  <span>{creator?.name || "Unknown"}</span>
                </div>
              </div>
            </div>

            <div className={styles.stepStatusSection}>
              <span className={styles.metadataLabel}>Status</span>
              <div className={styles.stepStatusActionRow}>
                <span
                  className={`${styles.stepStatusPill} ${
                    styles[
                      `status${(props.stepStatuses[props.indivisual.id] || "Todo").replace(" ", "")}`
                    ]
                  }`}
                >
                  <Circle size={8} fill="currentColor" />
                  {props.stepStatuses[props.indivisual.id] || "Todo"}
                </span>
                <button
                  type="button"
                  className={styles.completeStepButton}
                  onClick={() => onChangeStatus("Done")}
                  disabled={
                    (props.stepStatuses[props.indivisual.id] || "Todo") ===
                    "Done"
                  }
                >
                  <Check size={14} />
                  Mark as Done
                </button>
              </div>
            </div>

            <section className={styles.panelSection}>
              <div className={styles.panelSectionHeading}>
                <h3>Dependencies</h3>
                <span className={styles.itemCountBadge}>{dependencies.length}</span>
              </div>
              {dependencies.length ? (
                <ul className={styles.dependencyList}>
                  {dependencies.map((dependency) => {
                    const dependencyStatus =
                      props.stepStatuses[dependency.id] || "Todo";
                    return (
                      <li key={dependency.id}>
                        <button
                          type="button"
                          className={styles.dependencyItem}
                          onClick={() => {
                            props.positioning(dependency.p);
                            props.setIndivisual(dependency);
                          }}
                        >
                          <Circle
                            size={8}
                            fill="currentColor"
                            className={
                              styles[
                                `status${dependencyStatus.replace(" ", "")}`
                              ]
                            }
                          />
                          <span className={styles.dependencyId}>
                            ID-{String(dependency.epNumber).padStart(3, "0")}
                          </span>
                          <span className={styles.dependencyTitle}>
                            {dependency.title}
                          </span>
                          <span
                            className={`${styles.dependencyStatus} ${
                              styles[
                                `status${dependencyStatus.replace(" ", "")}`
                              ]
                            }`}
                          >
                            {dependencyStatus}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className={styles.emptySectionMessage}>No dependencies</p>
              )}
            </section>

            <section className={styles.panelSection}>
              <div className={styles.panelSectionHeading}>
                <h3>Tasks</h3>
                <span className={styles.itemCountBadge}>{tasks.length}</span>
              </div>
              {tasks.length ? (
                <ul className={styles.taskList}>
                  {tasks.map((task) => {
                    return (
                      <li className={styles.taskItem} key={task.id}>
                        <button
                          type="button"
                          className={`${styles.taskCheckbox} ${
                            task.completed ? styles.taskCompleted : ""
                          }`}
                          aria-label={
                            task.completed
                              ? `Mark ${task.title} as incomplete`
                              : `Mark ${task.title} as complete`
                          }
                          aria-pressed={task.completed}
                          onClick={() => onToggleTask(task.id)}
                        >
                          {task.completed && <Check size={11} />}
                        </button>
                        <MemberSelect
                          options={memberOptions}
                          value={task.owner || ""}
                          onChange={(value) =>
                            onChangeTaskOwner(task.id, value || undefined)
                          }
                          triggerClassName={styles.taskOwnerPicker}
                          avatarSize="2xs"
                          ariaLabel={`Assign ${task.title} to a member`}
                        />
                        {editingTaskId === task.id ? (
                          <input
                            className={styles.taskTitleInput}
                            value={editingTaskTitle}
                            aria-label={`Edit ${task.title}`}
                            autoFocus
                            onChange={(event) =>
                              setEditingTaskTitle(event.target.value)
                            }
                            onKeyDown={(event) => {
                              if (event.key === "Enter") {
                                event.preventDefault();
                                void onSaveTaskEditing(task.id);
                              }
                              if (event.key === "Escape") {
                                onCancelTaskEditing();
                              }
                            }}
                          />
                        ) : (
                          <span
                            className={`${styles.taskTitle} ${
                              task.completed ? styles.taskTitleCompleted : ""
                            }`}
                          >
                            {task.title}
                          </span>
                        )}
                        {editingTaskId === task.id ? (
                          <span className={styles.taskEditActions}>
                            <button
                              type="button"
                              className={styles.taskEditAction}
                              aria-label="Save task"
                              title="Save task"
                              disabled={!editingTaskTitle.trim()}
                              onClick={() => void onSaveTaskEditing(task.id)}
                            >
                              <Check size={13} />
                            </button>
                            <button
                              type="button"
                              className={styles.taskEditAction}
                              aria-label="Cancel task edit"
                              title="Cancel task edit"
                              onClick={onCancelTaskEditing}
                            >
                              ×
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            className={styles.editTask}
                            aria-label={`Edit ${task.title}`}
                            title={`Edit ${task.title}`}
                            onClick={() => onStartTaskEditing(task)}
                          >
                            <Pencil size={13} />
                          </button>
                        )}
                        <button
                          type="button"
                          className={styles.removeTask}
                          aria-label={`Delete ${task.title}`}
                          title={`Delete ${task.title}`}
                          onClick={() => void onDeleteTask(task.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className={styles.emptySectionMessage}>No tasks yet.</p>
              )}
              <form className={styles.taskForm} onSubmit={onSubmitTask}>
                <input
                  value={taskText}
                  onChange={(event) => setTaskText(event.target.value)}
                  placeholder="Add a task..."
                  aria-label="Add a task"
                />
                <button
                  type="submit"
                  aria-label="Add task"
                  disabled={!taskText.trim()}
                >
                  <Plus size={15} />
                </button>
              </form>
            </section>

            <section className={styles.panelSection}>
              <div className={styles.panelSectionHeading}>
                <h3>Attachments</h3>
                <span className={styles.itemCountBadge}>{attachments.length}</span>
                <input
                  ref={attachmentInputRef}
                  className={styles.attachmentInput}
                  type="file"
                  multiple
                  aria-label="Select attachments"
                  onChange={onChangeAttachments}
                />
                <button
                  type="button"
                  className={styles.attachmentAction}
                  aria-label="Add attachments"
                  title="Add attachments"
                  onClick={() => attachmentInputRef.current?.click()}
                >
                  <Paperclip size={14} />
                </button>
              </div>
              {attachments.length ? (
                <ul className={styles.attachmentList}>
                  {attachments.map((attachment) => {
                    const { id, previewUrl } = attachment;
                    return (
                      <li className={styles.attachmentItem} key={id}>
                      {previewUrl ? (
                        <button
                          type="button"
                          className={styles.attachmentPreviewButton}
                          aria-label={`Preview ${attachment.fileName}`}
                          onClick={() =>
                            setPreviewedAttachment(attachment)
                          }
                        >
                          <img
                            className={styles.attachmentPreview}
                            src={previewUrl}
                            alt=""
                          />
                        </button>
                      ) : (
                        <FileText size={14} className={styles.attachmentIcon} />
                      )}
                      <span className={styles.attachmentInfo}>
                        <span
                          className={styles.attachmentName}
                          title={attachment.fileName}
                        >
                          {attachment.fileName}
                        </span>
                        <span className={styles.attachmentSize}>
                          {formatFileSize(attachment.fileSize)} ·{" "}
                          {attachment.uploadStatus === "uploading"
                            ? `Uploading ${Math.round(attachment.uploadProgress || 0)}%`
                            : attachment.uploadStatus === "completed"
                              ? "Uploaded"
                              : "Upload failed"}
                        </span>
                        {attachment.downloadError && (
                          <span className={styles.attachmentError} role="alert">
                            {attachment.downloadError}
                          </span>
                        )}
                      </span>
                      {attachment.uploadStatus === "failed" && (
                        <button
                          type="button"
                          className={styles.retryAttachment}
                          aria-label={`Retry upload for ${attachment.fileName}`}
                          title={attachment.uploadError || "Retry upload"}
                          onClick={() => onRetryAttachment(attachment)}
                        >
                          Retry
                        </button>
                      )}
                      {attachment.uploadStatus === "completed" && (
                        <button
                          type="button"
                          className={styles.downloadAttachment}
                          aria-label={`Download ${attachment.fileName}`}
                          title="Download"
                          disabled={attachment.isDownloading}
                          onClick={() => void onDownloadAttachment(attachment)}
                        >
                          <Download size={13} />
                        </button>
                      )}
                      <button
                        type="button"
                        className={styles.removeAttachment}
                        aria-label={`Remove ${attachment.fileName}`}
                        title={attachment.uploadStatus === "uploading" ? "Cancel upload" : "Delete"}
                        onClick={() => onRemoveAttachment(attachment)}
                      >
                        <Trash2 size={13} />
                      </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className={styles.emptySectionMessage}>No attachments yet.</p>
              )}
            </section>

            <section
              className={`${styles.panelSection} ${styles.messageSection}`}
            >
              <div className={styles.panelSectionHeading}>
                <h3>Messages</h3>
                <button type="button" className={styles.viewAllMessagesButton}>
                  View all
                </button>
              </div>
              {messages.length ? (
                <ul className={styles.messageList}>
                  {messages.map((item) => (
                    <li className={styles.messageItem} key={item.id}>
                      <span className={styles.messageAvatar}>Y</span>
                      <div className={styles.messageContent}>
                        <span>{item.text}</span>
                        {editingMessageId === item.id ? (
                          <input
                            className={styles.messageEditInput}
                            value={editingMessageText}
                            aria-label="Edit message"
                            autoFocus
                            onChange={(event) =>
                              setEditingMessageText(event.target.value)
                            }
                            onKeyDown={(event) => {
                              if (event.key === "Enter") {
                                event.preventDefault();
                                void onSaveMessageEditing(item.id);
                              }
                              if (event.key === "Escape") {
                                onCancelMessageEditing();
                              }
                            }}
                          />
                        ) : (
                          item.comment && (
                          <span className={styles.messageBody}>
                            {item.comment}
                          </span>
                          )
                        )}
                        <time>{getMessageTimeLabel(item.createdAt)}</time>
                      </div>
                      {editingMessageId === item.id ? (
                        <span className={styles.messageEditActions}>
                          <button
                            type="button"
                            className={styles.messageAction}
                            aria-label="Save message"
                            title="Save message"
                            disabled={!editingMessageText.trim()}
                            onClick={() => void onSaveMessageEditing(item.id)}
                          >
                            <Check size={13} />
                          </button>
                          <button
                            type="button"
                            className={styles.messageAction}
                            aria-label="Cancel message edit"
                            title="Cancel message edit"
                            onClick={onCancelMessageEditing}
                          >
                            ×
                          </button>
                        </span>
                      ) : (
                        <span className={styles.messageActions}>
                          <button
                            type="button"
                            className={styles.messageAction}
                            aria-label="Edit message"
                            title="Edit message"
                            onClick={() => onStartMessageEditing(item)}
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            type="button"
                            className={styles.messageAction}
                            aria-label="Delete message"
                            title="Delete message"
                            onClick={() => void onDeleteMessage(item.id)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.emptySectionMessage}>No messages yet.</p>
              )}
              <form className={styles.messageForm} onSubmit={onSubmitMessage}>
                <input
                  value={messageText}
                  onChange={(event) => setMessageText(event.target.value)}
                  placeholder="Write a message..."
                  aria-label="Write a message"
                />
                <button
                  type="submit"
                  aria-label="Send message"
                  disabled={!messageText.trim()}
                >
                  <Send size={15} />
                </button>
              </form>
            </section>
          </div>
        )}
      </SidePanel>
      <Modal
        isOpen={Boolean(attachmentToDelete)}
        placement="center"
        title="Delete attachment?"
        okText={isDeletingAttachment ? "Deleting..." : "Delete"}
        cancelText="Cancel"
        showCancelButton
        onOk={() => void onConfirmRemoveAttachment()}
        onCancel={() => {
          if (!isDeletingAttachment) setAttachmentToDelete(null);
        }}
        onClose={() => {
          if (!isDeletingAttachment) setAttachmentToDelete(null);
        }}
      >
        <p>
          Delete <strong>{attachmentToDelete?.attachment.fileName}</strong>?
          {attachmentToDelete?.attachment.uploadStatus === "completed" &&
            " This removes the file from storage and cannot be undone."}
        </p>
        {attachmentDeleteError && (
          <p className={styles.attachmentError} role="alert">{attachmentDeleteError}</p>
        )}
      </Modal>
      <Modal
        isOpen={Boolean(previewedAttachment)}
        placement="center"
        size="cover"
        title=""
        footer={false}
        className={styles.imagePreviewDialog}
        bodyClassName={styles.imagePreviewBody}
        backdropClassName={styles.imagePreviewBackdrop}
        positionerClassName={styles.imagePreviewPositioner}
        style={{
          width: "auto",
          maxWidth: "calc(100vw - 48px)",
          maxHeight: "calc(100vh - 48px)",
          overflow: "hidden",
          borderRadius: 8,
          background: "#fff",
        }}
        onCancel={() => setPreviewedAttachment(null)}
        onClose={() => setPreviewedAttachment(null)}
      >
        {previewedAttachment?.previewUrl && (
          <img
            className={styles.imagePreviewImage}
            src={previewedAttachment.previewUrl}
            alt={previewedAttachment.fileName}
          />
        )}
      </Modal>
    </>
  );
}
