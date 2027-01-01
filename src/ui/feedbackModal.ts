import {
  buildFeedbackPayload,
  MAX_MESSAGE_CHARS,
  submitFeedback,
} from '../app/feedback.ts';
import type { I18n } from '../i18n/index.ts';

export interface FeedbackModalOptions {
  context: Record<string, unknown>;
  screenshotPngB64: string;
  i18n: I18n;
  onSubmitted?(): void;
  onClose(): void;
}

export function renderFeedbackModal(
  container: HTMLElement,
  opts: FeedbackModalOptions,
): HTMLElement {
  const { i18n } = opts;
  const hasScreenshot = opts.screenshotPngB64.length > 0;
  let submitting = false;

  const overlay = document.createElement('div');
  overlay.className = 'vg-overlay vg-feedback-overlay';
  overlay.dataset.modal = 'feedback';

  const card = document.createElement('div');
  card.className = 'vg-modal vg-feedback-modal';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-label', i18n.t('feedbackTitle'));

  const header = document.createElement('div');
  header.className = 'vg-modal-head';
  const title = document.createElement('h2');
  title.className = 'vg-modal-title';
  title.textContent = i18n.t('feedbackTitle');
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'vg-close-btn';
  closeBtn.dataset.action = 'close-feedback';
  closeBtn.setAttribute('aria-label', i18n.t('close'));
  closeBtn.textContent = '✕';
  const handleClose = (): void => {
    textarea.blur();
    const activeEl = document.activeElement as HTMLElement | null;
    if (activeEl && typeof activeEl.blur === 'function') {
      activeEl.blur();
    }
    window.scrollTo(0, 0);
    opts.onClose();
  };
  closeBtn.addEventListener('click', handleClose);
  header.append(title, closeBtn);

  const sub = document.createElement('p');
  sub.className = 'vg-modal-sub';
  sub.textContent = i18n.t('feedbackSubtitle');

  // Direct free-text input (<= 300 chars), zero category friction
  const noteWrap = document.createElement('div');
  noteWrap.className = 'vg-note-wrap';

  const textarea = document.createElement('textarea');
  textarea.className = 'vg-textarea';
  textarea.rows = 4;
  textarea.maxLength = MAX_MESSAGE_CHARS;
  textarea.placeholder = i18n.t('feedbackPlaceholder');
  textarea.setAttribute('aria-label', i18n.t('feedbackPlaceholder'));

  const counter = document.createElement('div');
  counter.className = 'vg-char-count';
  counter.textContent = `0 / ${MAX_MESSAGE_CHARS}`;

  noteWrap.append(textarea, counter);

  // Snapshot status badge
  const snapBadge = document.createElement('div');
  snapBadge.className = 'vg-snap-badge';
  snapBadge.hidden = !hasScreenshot;
  snapBadge.textContent = `📷 ${i18n.t('feedbackScreenshotReady')}`;

  // Status banner
  const statusEl = document.createElement('div');
  statusEl.className = 'vg-feedback-status';
  statusEl.setAttribute('role', 'status');
  statusEl.hidden = true;

  // Footer actions
  const footer = document.createElement('div');
  footer.className = 'vg-modal-actions';

  const sendBtn = document.createElement('button');
  sendBtn.type = 'button';
  sendBtn.className = 'vg-btn vg-btn-gold';
  sendBtn.dataset.action = 'submit-feedback';
  sendBtn.textContent = i18n.t('feedbackSend');

  const syncSendDisabled = (): void => {
    sendBtn.disabled = submitting || (!hasScreenshot && textarea.value.trim().length === 0);
  };
  syncSendDisabled();

  textarea.addEventListener('input', () => {
    if (textarea.value.length > MAX_MESSAGE_CHARS) {
      textarea.value = textarea.value.slice(0, MAX_MESSAGE_CHARS);
    }
    counter.textContent = `${textarea.value.length} / ${MAX_MESSAGE_CHARS}`;
    syncSendDisabled();
  });
  textarea.addEventListener('blur', () => {
    window.scrollTo(0, 0);
  });

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'vg-btn vg-btn-ghost';
  cancelBtn.dataset.action = 'cancel-feedback';
  cancelBtn.textContent = i18n.t('close');
  cancelBtn.addEventListener('click', handleClose);

  sendBtn.addEventListener('click', () => {
    if (submitting || sendBtn.disabled) return;
    submitting = true;
    sendBtn.disabled = true;
    sendBtn.textContent = i18n.t('feedbackSending');
    statusEl.hidden = true;

    const payload = buildFeedbackPayload({
      category: 'other',
      message: textarea.value,
      context: opts.context,
      screenshotPngB64: opts.screenshotPngB64,
    });

    void submitFeedback(payload)
      .then((res) => {
        if (res.ok) {
          opts.onSubmitted?.();
          handleClose();
        } else {
          submitting = false;
          sendBtn.textContent = i18n.t('feedbackSend');
          syncSendDisabled();
          statusEl.textContent = i18n.t('feedbackError');
          statusEl.className = 'vg-feedback-status is-error';
          statusEl.hidden = false;
        }
      })
      .catch(() => {
        submitting = false;
        sendBtn.textContent = i18n.t('feedbackSend');
        syncSendDisabled();
        statusEl.textContent = i18n.t('feedbackError');
        statusEl.className = 'vg-feedback-status is-error';
        statusEl.hidden = false;
      });
  });

  footer.append(sendBtn, cancelBtn);
  card.append(header, sub, noteWrap, snapBadge, statusEl, footer);
  overlay.appendChild(card);
  container.appendChild(overlay);
  return overlay;
}
