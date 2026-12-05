/**
 * Upload of an approved HTML starter file to Site Pages (WS-J). Every rule is enforced here
 * AND again by the write provider (defence in depth):
 * - the approval must be bound to the exact content (stableHash) and carry approvedAt;
 * - 'Allow HTML files' known disabled refuses; unknown needs the administrator's attestation (D-041);
 * - an existing file is never overwritten (W4).
 * The caller records the returned ICreatedObject in the rollback manifest.
 */
import { type ICreatedObject, type UploadHtmlStarter, WriteRefusedError, stableHash } from '../../../contracts';
import { assertSafeFileName } from '../guard';

export const uploadHtmlStarter: UploadHtmlStarter = async (input): Promise<ICreatedObject> => {
  const { file, approval, runId, webUrl, sitePagesFolder, provider } = input;
  if (!file || typeof file.html !== 'string') {
    throw new WriteRefusedError('invalid-request', 'Refused: there is no starter file to upload.');
  }
  if (!approval || !approval.approvedAt || approval.contentHash !== stableHash(file.html)) {
    throw new WriteRefusedError('not-approved', 'Refused: this exact file content has not been approved for upload.');
  }
  assertSafeFileName(file.fileName, ['html']);
  const folder = (sitePagesFolder || '').replace(/\/+$/, '');
  // eslint-disable-next-line no-control-regex -- control characters are exactly what is refused
  if (!/^\/[^\u0000-\u001f\\]*$/.test(folder) || /(^|\/)\.\.?(\/|$)/.test(folder)) {
    throw new WriteRefusedError('invalid-request', 'Refused: the Site Pages folder must be a server-relative path.');
  }
  if (!provider.isAllowedTarget(webUrl)) {
    throw new WriteRefusedError('outside-allow-list', 'Refused: the target is outside the allow-list for this run.', webUrl);
  }
  const settings = await provider.getHtmlFilesState(webUrl);
  if (settings.allowHtmlFiles === 'disabled') {
    throw new WriteRefusedError('html-files-disabled', "Refused: 'Allow HTML files' is off for this site. This tool does not change that setting.", webUrl);
  }
  if (settings.allowHtmlFiles !== 'enabled' && approval.allowHtmlFilesAttested !== true) {
    throw new WriteRefusedError(
      'not-approved',
      "Refused: 'Allow HTML files' could not be read. An administrator must confirm it is on before the upload.",
      webUrl
    );
  }
  // Never overwrite (W4): checked here and again by the provider.
  const target = folder + '/' + file.fileName;
  const state = await provider.getFileState(webUrl, target);
  if (state.exists) {
    throw new WriteRefusedError('target-exists', 'Refused: a file with this name already exists; nothing was overwritten.', target);
  }
  return provider.uploadFile({
    runId,
    webUrl,
    folderServerRelativeUrl: folder,
    fileName: file.fileName,
    content: file.html,
    approval
  });
};
