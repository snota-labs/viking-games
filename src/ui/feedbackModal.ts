import {
  buildFeedbackPayload,
  MAX_MESSAGE_CHARS,
  submitFeedbackWithQueue,
} from '../app/feedback.ts';
import type { I18n } from '../i18n/index.ts';

export interface FeedbackModalOptions {
  context: Record<string, unknown>;
  screenshotPngB64: string;
  i18n: I18n;
  onSubmitted?(): void;
  onQueued?(): void;
  onQueueChanged?(): void;
  onAfterError?(): void;
  onClose(): void;
}

/**
 * Syncs a subtle red badge dot on Feedback buttons whenever unsent offline feedback is queued.
 */
export function applyFeedbackPendingDot(
  button: HTMLButtonElement,
  pendingCount: number,
  i18n: I18n,
): void {
  const existing = button.querySelector<HTMLElement>('[data-role="feedback-pending-dot"]');
  if (pendingCount > 0) {
    button.classList.add('has-pending-feedback');
    button.dataset.pendingCount = String(pendingCount);
    button.setAttribute('aria-label', i18n.t('feedbackPendingAria'));
    if (!existing) {
      const dot = document.createElement('span');
      dot.className = 'vg-feedback-dot';
      dot.dataset.role = 'feedback-pending-dot';
      dot.setAttribute('aria-hidden', 'true');
      button.appendChild(dot);
    }
  } else {
    button.classList.remove('has-pending-feedback');
    delete button.dataset.pendingCount;
    button.removeAttribute('aria-label');
    existing?.remove();
  }
}

export function renderFeedbackModal(
  container: HTMLElement,
  opts: FeedbackModalOptions,
): HTMLElement {
  const { i18n } = opts;
  const hasScreenshot = opts.screenshotPngB64.length > 0;
  let submitting = false;
  let closed = false;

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

  const onWindowOnline = (): void => {
    if (closed || submitting) return;
    syncSendDisabled();
    if (!statusEl.hidden) {
      opts.onAfterError?.();
    }
  };

  const handleClose = (): void => {
    if (closed) return;
    closed = true;
    window.removeEventListener('online', onWindowOnline);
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
    if (!statusEl.hidden) {
      statusEl.hidden = true;
    }
    syncSendDisabled();
  });
  textarea.addEventListener('blur', () => {
    window.scrollTo(0, 0);
  });

  window.addEventListener('online', onWindowOnline);

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'vg-btn vg-btn-ghost';
  cancelBtn.dataset.action = 'cancel-feedback';
  cancelBtn.textContent = i18n.t('close');
  cancelBtn.addEventListener('click', handleClose);

  const recoverAfterError = (): void => {
    if (closed) return;
    submitting = false;
    sendBtn.removeAttribute('aria-busy');
    sendBtn.textContent = i18n.t('feedbackSend');
    syncSendDisabled();
    statusEl.textContent = i18n.t('feedbackError');
    statusEl.className = 'vg-feedback-status is-error';
    statusEl.hidden = false;
    // Refresh WebKit fixed-overlay hit-testing after keyboard dismissal & error banner reflow
    // so tapping Send again responds immediately without needing to re-focus the textarea.
    window.scrollTo(0, 0);
    void card.offsetHeight;
    opts.onAfterError?.();
  };

  sendBtn.addEventListener('click', () => {
    if (closed || submitting || sendBtn.disabled) return;
    // Dismiss iOS software keyboard cleanly before mutating button/error state
    textarea.blur();
    window.scrollTo(0, 0);

    submitting = true;
    sendBtn.setAttribute('aria-busy', 'true');
    sendBtn.disabled = true;
    sendBtn.textContent = i18n.t('feedbackSending');
    statusEl.hidden = true;

    const payload = buildFeedbackPayload({
      category: 'other',
      message: textarea.value,
      context: opts.context,
      screenshotPngB64: opts.screenshotPngB64,
    });

    void submitFeedbackWithQueue(payload)
      .then((res) => {
        if (closed) {
          if (res.outcome === 'queued' || res.outcome === 'sent') {
            opts.onQueueChanged?.();
          }
          return;
        }
        if (res.outcome === 'sent') {
          opts.onSubmitted?.();
          handleClose();
        } else if (res.outcome === 'queued') {
          opts.onQueued?.();
          handleClose();
        } else {
          recoverAfterError();
        }
      })
      .catch(() => {
        recoverAfterError();
      });
  });

  footer.append(sendBtn, cancelBtn);
  card.append(header, sub, noteWrap, snapBadge, statusEl, footer);
  overlay.appendChild(card);
  container.appendChild(overlay);
  return overlay;
}
