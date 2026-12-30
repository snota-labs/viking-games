import {
  buildFeedbackPayload,
  FEEDBACK_CATEGORIES,
  MAX_MESSAGE_CHARS,
  submitFeedback,
  type FeedbackCategory,
} from '../app/feedback.ts';
import type { I18n, I18nKey } from '../i18n/index.ts';

const CATEGORY_KEYS: Record<FeedbackCategory, I18nKey> = {
  bug: 'feedbackCat_bug',
  difficulty: 'feedbackCat_difficulty',
  controls: 'feedbackCat_controls',
  visuals: 'feedbackCat_visuals',
  idea: 'feedbackCat_idea',
  other: 'feedbackCat_other',
};

export interface FeedbackModalOptions {
  context: Record<string, unknown>;
  screenshotPngB64: string;
  i18n: I18n;
  onClose(): void;
}

export function renderFeedbackModal(
  container: HTMLElement,
  opts: FeedbackModalOptions,
): HTMLElement {
  const { i18n } = opts;
  let selectedCategory: FeedbackCategory = 'idea';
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
    window.scrollTo(0, 0);
    opts.onClose();
  };
  closeBtn.addEventListener('click', handleClose);
  header.append(title, closeBtn);

  const sub = document.createElement('p');
  sub.className = 'vg-modal-sub';
  sub.textContent = i18n.t('feedbackSubtitle');

  // 1-tap category chips
  const chips = document.createElement('div');
  chips.className = 'vg-chip-grid';
  const chipButtons: HTMLButtonElement[] = [];

  for (const cat of FEEDBACK_CATEGORIES) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `vg-chip${cat === selectedCategory ? ' is-selected' : ''}`;
    chip.dataset.category = cat;
    chip.setAttribute('aria-pressed', String(cat === selectedCategory));
    chip.textContent = i18n.t(CATEGORY_KEYS[cat]);
    chip.addEventListener('click', () => {
      selectedCategory = cat;
      for (const b of chipButtons) {
        const active = b.dataset.category === selectedCategory;
        b.classList.toggle('is-selected', active);
        b.setAttribute('aria-pressed', String(active));
      }
    });
    chipButtons.push(chip);
    chips.appendChild(chip);
  }

  // Optional short note (<= 300 chars)
  const noteWrap = document.createElement('div');
  noteWrap.className = 'vg-note-wrap';

  const textarea = document.createElement('textarea');
  textarea.className = 'vg-textarea';
  textarea.rows = 3;
  textarea.maxLength = MAX_MESSAGE_CHARS;
  textarea.placeholder = i18n.t('feedbackPlaceholder');
  textarea.setAttribute('aria-label', i18n.t('feedbackPlaceholder'));

  const counter = document.createElement('div');
  counter.className = 'vg-char-count';
  counter.textContent = `0 / ${MAX_MESSAGE_CHARS}`;

  textarea.addEventListener('input', () => {
    if (textarea.value.length > MAX_MESSAGE_CHARS) {
      textarea.value = textarea.value.slice(0, MAX_MESSAGE_CHARS);
    }
    counter.textContent = `${textarea.value.length} / ${MAX_MESSAGE_CHARS}`;
  });
  textarea.addEventListener('blur', () => {
    window.scrollTo(0, 0);
  });

  noteWrap.append(textarea, counter);

  // Snapshot status badge
  const snapBadge = document.createElement('div');
  snapBadge.className = 'vg-snap-badge';
  snapBadge.hidden = !opts.screenshotPngB64;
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

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'vg-btn vg-btn-ghost';
  cancelBtn.dataset.action = 'cancel-feedback';
  cancelBtn.textContent = i18n.t('close');
  cancelBtn.addEventListener('click', handleClose);

  sendBtn.addEventListener('click', () => {
    if (submitting) return;
    submitting = true;
    sendBtn.disabled = true;
    sendBtn.textContent = i18n.t('feedbackSending');
    statusEl.hidden = true;

    const payload = buildFeedbackPayload({
      category: selectedCategory,
      message: textarea.value,
      context: opts.context,
      screenshotPngB64: opts.screenshotPngB64,
    });

    void submitFeedback(payload)
      .then((res) => {
        if (res.ok) {
          statusEl.textContent = `✓ ${i18n.t('feedbackThanks')}`;
          statusEl.className = 'vg-feedback-status is-ok';
          statusEl.hidden = false;
          sendBtn.hidden = true;
          textarea.disabled = true;
          for (const b of chipButtons) b.disabled = true;
        } else {
          submitting = false;
          sendBtn.disabled = false;
          sendBtn.textContent = i18n.t('feedbackSend');
          statusEl.textContent = i18n.t('feedbackError');
          statusEl.className = 'vg-feedback-status is-error';
          statusEl.hidden = false;
        }
      })
      .catch(() => {
        submitting = false;
        sendBtn.disabled = false;
        sendBtn.textContent = i18n.t('feedbackSend');
        statusEl.textContent = i18n.t('feedbackError');
        statusEl.className = 'vg-feedback-status is-error';
        statusEl.hidden = false;
      });
  });

  footer.append(sendBtn, cancelBtn);
  card.append(header, sub, chips, noteWrap, snapBadge, statusEl, footer);
  overlay.appendChild(card);
  container.appendChild(overlay);
  return overlay;
}
