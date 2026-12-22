import * as FileSystem from 'expo-file-system';
import { apiRequest } from './apiClient';
import { keystore } from '@/storage/keystore';
import { envConfig } from '@/config/env';
import {
  decryptAttachmentBytes,
  encryptAttachmentBytes,
  fromBase64,
  toBase64,
} from '@/crypto/voxaE2eeProtocol';
import type { MessageAttachment } from '@/types/models';
import {validateMediaReference} from './attachmentMetadata';

export async function uploadMedia(
  conversationId: string,
  asset: { uri: string; name: string; mimeType: string; size?: number }
): Promise<MessageAttachment> {
  const info = await FileSystem.getInfoAsync(asset.uri);
  if (!info.exists || (info.size ?? asset.size ?? 0) > 20 * 1024 * 1024 - 16)
    throw new Error('Choose a file smaller than 20 MB.');
  const plain = await FileSystem.readAsStringAsync(asset.uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  const encrypted = encryptAttachmentBytes(fromBase64(plain));
  const temporary = FileSystem.cacheDirectory + 'upload-' + Date.now() + '.bin';
  try {
    await FileSystem.writeAsStringAsync(temporary, toBase64(encrypted.encryptedBytes), {
      encoding: FileSystem.EncodingType.Base64,
    });
    const form = new FormData();
    form.append('conversationId', conversationId);
    form.append('file', {
      uri: temporary,
      name: 'encrypted.bin',
      type: 'application/octet-stream',
    } as unknown as Blob);
    const result = await apiRequest<{ storageKey: string; remoteUrl: string }>(
      '/api/v1/media/upload',
      { method: 'POST', body: form }
    );
    return {
      id: result.storageKey,
      fileName: asset.name,
      mimeType: asset.mimeType,
      sizeBytes: info.size ?? asset.size ?? 0,
      localUri: asset.uri,
      remoteUrl: result.remoteUrl,
      fileKeyB64: encrypted.fileKeyB64,
      ivB64: encrypted.ivB64,
      ciphertextSha256Hex: encrypted.ciphertextSha256Hex,
    };
  } finally {
    await FileSystem.deleteAsync(temporary, { idempotent: true });
  }
}

const downloads = new Map<string, Promise<string>>();
export async function clearDownloadedMedia(): Promise<void> {
  if (!FileSystem.cacheDirectory) return;
  const names = await FileSystem.readDirectoryAsync(FileSystem.cacheDirectory);
  for (const name of names) {
    if (name.startsWith('media-') && !name.includes('/') && !name.includes('\\')) {
      await FileSystem.deleteAsync(FileSystem.cacheDirectory + name, { idempotent: true });
    }
  }
}
export function retrieveMedia(attachment: MessageAttachment): Promise<string> {
  if (!downloads.has(attachment.id)) {
    downloads.set(
      attachment.id,
      download(attachment).finally(() => downloads.delete(attachment.id))
    );
  }
  return downloads.get(attachment.id)!;
}

async function download(attachment: MessageAttachment): Promise<string> {
  validateMediaReference(attachment);
  if(!FileSystem.cacheDirectory)throw new Error('Media storage is unavailable.');
  if (attachment.localUri && (await FileSystem.getInfoAsync(attachment.localUri)).exists)
    return attachment.localUri;
  if (
    !attachment.remoteUrl?.startsWith('/api/v1/media/') ||
    !attachment.fileKeyB64 ||
    !attachment.ivB64 ||
    !attachment.ciphertextSha256Hex
  )
    throw new Error('This older attachment has no downloadable file.');
  const extension = attachment.fileName.match(/\.[a-z0-9]{1,8}$/i)?.[0] ?? '.bin';
  const output = FileSystem.cacheDirectory + 'media-' + attachment.id + extension;
  if ((await FileSystem.getInfoAsync(output)).exists) return output;
  const token = await keystore.getAccessToken();
  const response = await fetch(envConfig.apiBaseUrl + attachment.remoteUrl, {
    headers: { Authorization: 'Bearer ' + token },
  });
  if (!response.ok)
    throw new Error(
      response.status === 404
        ? 'This attachment expired or is unavailable.'
        : 'Could not download media. Please retry.'
    );
  const plain = decryptAttachmentBytes(
    new Uint8Array(await response.arrayBuffer()),
    attachment.fileKeyB64,
    attachment.ivB64,
    attachment.ciphertextSha256Hex
  );
  await FileSystem.writeAsStringAsync(output, toBase64(plain), {
    encoding: FileSystem.EncodingType.Base64,
  });
  return output;
}

export async function retrieveViewOnce(
  messageId: string,
  attachment: MessageAttachment,
  downloadToken: string
): Promise<string> {
  if (
    !attachment.remoteUrl?.startsWith('/api/v1/media/') ||
    !attachment.fileKeyB64 ||
    !attachment.ivB64 ||
    !attachment.ciphertextSha256Hex
  ) {
    throw new Error('This View Once file is unavailable.');
  }
  const token = await keystore.getAccessToken();
  const response = await fetch(envConfig.apiBaseUrl + attachment.remoteUrl, {
    headers: { Authorization: 'Bearer ' + token, 'X-VOXA-View-Token': downloadToken },
  });
  if (!response.ok) throw new Error('This View Once file has expired or cannot be opened.');
  const plain = decryptAttachmentBytes(
    new Uint8Array(await response.arrayBuffer()),
    attachment.fileKeyB64,
    attachment.ivB64,
    attachment.ciphertextSha256Hex
  );
  const extension = attachment.fileName.match(/\.[a-z0-9]{1,8}$/i)?.[0] ?? '.bin';
  const output = FileSystem.cacheDirectory + 'once-' + messageId + extension;
  await FileSystem.writeAsStringAsync(output, toBase64(plain), {
    encoding: FileSystem.EncodingType.Base64,
  });
  return output;
}

export async function clearViewOnceCache(): Promise<void> {
  if (!FileSystem.cacheDirectory) return;
  for (const name of await FileSystem.readDirectoryAsync(FileSystem.cacheDirectory)) {
    if (name.startsWith('once-') && !name.includes('/') && !name.includes('\\')) {
      await FileSystem.deleteAsync(FileSystem.cacheDirectory + name, { idempotent: true });
    }
  }
}
