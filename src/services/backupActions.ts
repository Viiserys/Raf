import { getStorage } from '../storage';
import { backupFileName, buildBackupZip, parseBackupZip } from '../backup/zipBackup';
import { downloadBlob } from '../platform/files';

export async function downloadBackup() {
  const st = getStorage();
  const blob = await buildBackupZip(st);
  downloadBlob(blob, backupFileName());
  await st.setSetting('lastManualBackupAt', Date.now());
}

export async function restoreBackup(file: Blob, mode: 'merge' | 'replace') {
  const dump = await parseBackupZip(file);
  await getStorage().importAll(dump, mode);
  return dump.documents.length;
}
