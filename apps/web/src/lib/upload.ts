export interface UploadProgress {
  loaded: number;
  total: number;
}

export interface UploadResult {
  uploadId: string;
  fileName: string;
  size: number;
}

function errorMessage(status: number, code: unknown): string {
  if (code === 'file_too_large') return 'File is too large for the configured upload limit.';
  if (code === 'unsupported_file_type') return 'That file type is not supported. Use mp4, mov, mkv, webm, m4v or avi.';
  if (code === 'empty_file') return 'The selected file is empty.';
  if (code === 'missing_file_name') return 'The file has no name.';
  if (status === 401) return 'Your session expired. Log in again.';
  return 'Upload failed. Please try again.';
}

export function uploadFile(file: File, onProgress?: (progress: UploadProgress) => void): Promise<UploadResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/uploads');
    xhr.setRequestHeader('x-file-name', encodeURIComponent(file.name));
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.({ loaded: event.loaded, total: event.total });
    };
    xhr.onload = () => {
      let data: Record<string, unknown> = {};
      try {
        data = JSON.parse(xhr.responseText) as Record<string, unknown>;
      } catch {
        // Non-JSON error body; fall through to the generic message.
      }
      if (xhr.status >= 200 && xhr.status < 300 && typeof data.uploadId === 'string') {
        resolve(data as unknown as UploadResult);
      } else {
        reject(new Error(errorMessage(xhr.status, data.error)));
      }
    };
    xhr.onerror = () => reject(new Error('Upload failed. Check the connection and try again.'));
    xhr.onabort = () => reject(new Error('Upload cancelled.'));
    xhr.send(file);
  });
}
