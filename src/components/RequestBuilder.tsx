import { useEffect, useRef, useState } from 'react';
import { narrowScreen, useMediaQuery } from '../hooks/useMediaQuery';
import { emailDraftUrl, instagramUrl, siteConfig } from '../config/siteConfig';
import { Keycap, LedText, Ledger } from '../system';
import { SOUNDS, SoundPicker } from './SoundPicker';

// A commission request, put together by pressing keys. Each group is a row of
// keycaps where one can be held down. The choices fill in a brief, which goes
// out as an email or is copied for a DM.

const GROUPS = [
  { id: 'need', label: 'what do you need?', options: ['a full build', 'a mod or tune', 'help picking parts'] },
  { id: 'size', label: 'size', options: ['60%', '65%', '75%', 'tkl', 'full size', 'not sure'] },
  { id: 'sound', label: 'sound', options: [] }, // SoundPicker has these
  { id: 'parts', label: 'parts', options: ['i have them', 'some of them', 'none yet'] },
] as const;

type GroupId = (typeof GROUPS)[number]['id'];
type Choices = Partial<Record<GroupId, string>>;

const NEED_SHORT: Record<string, string> = { 'a full build': 'build', 'a mod or tune': 'mod', 'help picking parts': 'parts help' };

const known = (value?: string) => (value && value !== 'not sure' ? value : undefined);

/** A short name for the request, e.g. "65% thocky build", used as the email subject. */
function summary(choices: Choices) {
  return [known(choices.size), known(choices.sound), choices.need && NEED_SHORT[choices.need]].filter(Boolean).join(' ');
}

/** What the LED shows: size and sound, which fit its 16 characters ("full size clacky"). */
function headline(choices: Choices) {
  return [known(choices.size), known(choices.sound)].filter(Boolean).join(' ') || (choices.need ? NEED_SHORT[choices.need] : '');
}

/** One line per group: what the spec card shows and the brief says. */
function specs(choices: Choices): [label: string, value: string | undefined][] {
  const board = SOUNDS.find((sound) => sound.name === choices.sound)?.board;
  return GROUPS.map(({ id }) => [id, id === 'sound' && board ? `${choices.sound}, like your ${board.title}` : choices[id]]);
}

function compose(choices: Choices, notes: string) {
  const picked = specs(choices).flatMap(([label, value]) => (value ? [`${label}: ${value}`] : []));
  const sections = ['hi kaush,', picked.length ? "here's what i'm after:" : "i'm after a board.", picked.join('\n'), notes.trim()];
  return sections.filter(Boolean).join('\n\n');
}

export function openDmWithClipboard(
  message: string,
  url: string,
  openWindow: (url: string, target: string, features: string) => unknown,
  writeClipboard?: (text: string) => Promise<void>,
): Promise<boolean> {
  let copyPromise: Promise<void> | undefined;
  try {
    copyPromise = writeClipboard?.(message);
  } catch {
    copyPromise = undefined;
  }
  openWindow(url, '_blank', 'noopener,noreferrer');
  if (!copyPromise) return Promise.resolve(false);
  return copyPromise.then(
    () => true,
    () => false,
  );
}

/** `sound` starts the request with one of the sounds already chosen. */
export function RequestBuilder({ sound }: { sound?: string }) {
  const narrow = useMediaQuery(narrowScreen);
  const [choices, setChoices] = useState<Choices>({ sound });
  const [notes, setNotes] = useState('');
  const [copied, setCopied] = useState<false | 'done' | 'blocked'>(false);

  useEffect(() => {
    setChoices((current) => current.sound === sound ? current : { ...current, sound });
  }, [sound]);

  const subject = summary(choices);
  const led = headline(choices);
  // Fit longer combinations without moving the keys below the display.
  const ledCols = narrow && led.length <= 10 ? 60 : 96;
  const message = compose(choices, notes);
  const latestMessageRef = useRef(message);
  latestMessageRef.current = message;

  useEffect(() => {
    setCopied(false);
  }, [message]);

  const toggle = (group: GroupId, option: string) =>
    setChoices((current) => ({ ...current, [group]: current[group] === option ? undefined : option }));

  const sendEmail = () => {
    window.location.href = emailDraftUrl(subject ? `commission request: ${subject}` : 'commission request', message);
  };

  // Browsers leave the clipboard out on pages that aren't served over https.
  const writeClipboard = navigator.clipboard && ((text: string) => navigator.clipboard.writeText(text));
  const showCopied = (ok: boolean) => {
    if (latestMessageRef.current === message) setCopied(ok ? 'done' : 'blocked');
  };
  const copyBrief = () => {
    if (writeClipboard) writeClipboard(message).then(() => showCopied(true), () => showCopied(false));
    else showCopied(false);
  };
  const sendDm = () => {
    void openDmWithClipboard(message, instagramUrl, (url, target, features) => window.open(url, target, features), writeClipboard).then(showCopied);
  };

  return (
    <div className="overflow-hidden rounded-panel bg-panel shadow-[0_0_0_1px_var(--line)]">
      {/* what the request is, at a glance */}
      <div className="border-b border-line p-4 md:p-5">
        <div className="led-screen mx-auto max-w-lg !p-3.5">
          <div className="grid items-center max-sm:aspect-[60/9]">
            <LedText text={led || (narrow ? 'pick keys' : 'pick a few keys')} cols={ledCols} tone={led ? 'lit' : 'idle'} />
          </div>
        </div>
      </div>

      <div className="grid md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        {/* the keys */}
        <div className="space-y-5 p-4 md:p-6">
          {GROUPS.map((group) => (
            <fieldset key={group.id} className="min-w-0">
              <legend className="t-small mb-2.5 text-ash">{group.label}</legend>
              {group.id === 'sound' ? <SoundPicker value={choices.sound} onPick={(name) => toggle('sound', name)} /> : (
                <div role="group" aria-label={group.label} className="flex flex-wrap gap-2">
                  {group.options.map((option) => {
                    const on = choices[group.id] === option;
                    return (
                      <Keycap
                        key={option}
                        className="min-w-max grow basis-1/4 items-center"
                        aria-pressed={on}
                        align="label"
                        variant={on ? 'signal' : 'dark'}
                        down={on}
                        legend={option}
                        onClick={() => toggle(group.id, option)}
                      />
                    );
                  })}
                </div>
              )}
            </fieldset>
          ))}
        </div>

        {/* the brief it writes */}
        <div className="flex flex-col gap-5 border-t border-line bg-black/40 p-4 md:border-l md:border-t-0 md:p-6">
          <div className="rounded-xl border border-line p-4" aria-live="polite">
            <h3 className="t-small mb-3 text-bone">your brief</h3>
            <Ledger rows={specs(choices).map(([label, value]) => [label, value ?? '–'])} />
          </div>

          <label className="block">
            <span className="t-small mb-2 block text-ash">anything else?</span>
            <textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              rows={4}
              maxLength={1200}
              placeholder="the board you're picturing, parts you already have, links, a budget if you have one."
              className="t-body block w-full resize-y rounded-xl border border-white/25 bg-black/60 px-4 py-3 text-bone placeholder:text-ash focus:border-signal"
            />
          </label>

          <div className="space-y-3">
            <div className="flex flex-wrap gap-3">
              <Keycap variant="signal" align="label" legend="send as email" onClick={sendEmail} />
              <Keycap variant="dark" align="label" legend={`dm @${siteConfig.contact.instagram}`} onClick={sendDm} />
              <Keycap variant="dark" align="label" legend="copy brief" onClick={copyBrief} />
            </div>
            <p className="t-caption" aria-live="polite">
              {copied === 'done' && 'brief copied. paste it into the dm, or anywhere you like.'}
              {copied === 'blocked' && "couldn't copy it here. send it as an email instead."}
              {!copied && 'email opens with this filled in. dm copies it for you.'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
