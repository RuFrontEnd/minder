import * as AttachmentTypes from "@/types/apis/attachment";

const openDatabase = () => new Promise<IDBDatabase>((resolve, reject) => {
  if (typeof indexedDB === "undefined") { reject(new Error("IndexedDB is unavailable.")); return; }
  const request = indexedDB.open("minder-upload-sessions", 1);
  request.onupgradeneeded = () => {
    if (!request.result.objectStoreNames.contains("sessions")) request.result.createObjectStore("sessions", { keyPath: "uploadId" });
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error ?? new Error("Cannot open upload session cache."));
});

const saveUploadSession = async (session: AttachmentTypes.UploadSessionCache) => {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("sessions", "readwrite");
    tx.objectStore("sessions").put(session);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Cannot save upload session."));
    tx.onabort = () => reject(tx.error ?? new Error("Upload session save aborted."));
  }).finally(() => db.close());
};
const getUploadSession = async (uploadId: string) => {
  const db = await openDatabase();
  return new Promise<AttachmentTypes.UploadSessionCache | undefined>((resolve, reject) => {
    const tx = db.transaction("sessions", "readonly");
    const request = tx.objectStore("sessions").get(uploadId);
    request.onsuccess = () => resolve(request.result as AttachmentTypes.UploadSessionCache | undefined);
    request.onerror = () => reject(request.error ?? new Error("Cannot read upload session."));
    tx.oncomplete = () => db.close();
    tx.onabort = () => { db.close(); reject(tx.error ?? new Error("Upload session read aborted.")); };
  });
};
const listUploadSessions = async () => {
  const db = await openDatabase();
  return new Promise<AttachmentTypes.UploadSessionCache[]>((resolve, reject) => {
    const tx = db.transaction("sessions", "readonly");
    const request = tx.objectStore("sessions").getAll();
    request.onsuccess = () => resolve(request.result as AttachmentTypes.UploadSessionCache[]);
    request.onerror = () => reject(request.error ?? new Error("Cannot list upload sessions."));
    tx.oncomplete = () => db.close();
    tx.onabort = () => { db.close(); reject(tx.error ?? new Error("Upload session list aborted.")); };
  });
};
const removeUploadSession = async (uploadId: string) => {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("sessions", "readwrite");
    tx.objectStore("sessions").delete(uploadId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Cannot remove upload session."));
    tx.onabort = () => reject(tx.error ?? new Error("Upload session removal aborted."));
  }).finally(() => db.close());
};
export { getUploadSession, listUploadSessions, removeUploadSession, saveUploadSession };
