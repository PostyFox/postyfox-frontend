import { Capabilities, ContentRating, ServiceDefinition, UserConnector } from './api.models';
import { translate } from '@jsverse/transloco';
import { darkThemeActive } from './theme';

/** Label translation keys for {@link ContentRating}, shared by the connector settings and compose forms. */
export const contentRatingOptions: { value: ContentRating; label: string }[] = [
  { value: ContentRating.General, label: 'rating.general' },
  { value: ContentRating.Mature, label: 'rating.mature' },
  { value: ContentRating.Adult, label: 'rating.adult' },
  { value: ContentRating.Extreme, label: 'rating.extreme' },
];

/**
 * Presentation-only branding for known platforms: iconography and human copy.
 * This is deliberately NOT capability data: capabilities (title/media/threads/char-limit) come
 * from the API (`/api/services`, sourced from each connector's Describe()), and per-field metadata
 * (label/help/placeholder/type/link) + validation now travel in the service definition's
 * config/secure schema as field *descriptors* (see {@link parseFieldDescriptors}). This registry
 * only keeps what's coupled to the frontend's icon set: iconography, colour and platform blurb.
 *
 * Keyed by the platform string the API returns. Unknown platforms fall back to sane defaults, so
 * new connectors added server-side still render (just without bespoke branding).
 */

/**
 * One choice for a field that declares {@link FieldDescriptor.options}. `group` is the `<optgroup>`
 * heading it belongs under; consecutive options sharing a group are rendered together (see
 * {@link groupedOptions}). Ungrouped options stand alone.
 */
export interface FieldOption {
  value: string;
  label: string;
  group?: string;
}

/**
 * A single connector config/secret field, as declared by the backend service definition. Carries
 * both presentation (label/help/placeholder/type/link/options) and validation (required/pattern/
 * message/min-maxLength/options) metadata. The server enforces the validation keys authoritatively;
 * the client applies them for fast inline feedback via {@link validateField}.
 */
export interface FieldDescriptor {
  label: string;
  help?: string;
  /** For an `options` field, labels the blank “not set” choice. */
  placeholder?: string;
  type?: 'text' | 'password' | 'url' | 'tel';
  link?: { href: string; text: string };
  required?: boolean;
  /** Regex source the value must match (applied only when a value is present). */
  pattern?: string;
  /** Error shown when `pattern` (or `options`) fails, falls back to a generic message. */
  message?: string;
  minLength?: number;
  maxLength?: number;
  /**
   * A fixed set of choices. Present ⇒ render a `<select>` rather than a text box, and reject values
   * outside the list. Platforms whose fields are opaque numeric IDs (FurAffinity's category, theme,
   * species, gender) declare these so users pick a name instead of looking up a number.
   */
  options?: FieldOption[];
}

/** An `<optgroup>` worth of options; `label` is null for options that belong to no group. */
export interface FieldOptionGroup {
  label: string | null;
  options: FieldOption[];
}

/**
 * Collapse a descriptor's flat option list into `<optgroup>` runs, preserving the server's order.
 * Consecutive options sharing a `group` become one run; consecutive ungrouped ones become a run with
 * a null label, which the template renders as bare `<option>`s. A field with no options yields `[]`.
 */
export function groupedOptions(descriptor: FieldDescriptor | undefined): FieldOptionGroup[] {
  const groups: FieldOptionGroup[] = [];
  for (const option of descriptor?.options ?? []) {
    const label = option.group ?? null;
    const last = groups[groups.length - 1];
    if (last?.label === label) last.options.push(option);
    else groups.push({ label, options: [option] });
  }
  return groups;
}

export interface PlatformBrand {
  label: string;
  /** bootstrap-icon class. */
  icon: string;
  /** Brand colour (hex); `brandFor` resolves it for the active theme. */
  color: string;
  /** Lighter stand-in for dark mode, for brands too dark to read on a dark surface (issue #422). */
  darkColor?: string;
  /** `blurb`, `setup` and `docs.text` are translation keys in BRANDS; `brandFor` returns them translated. */
  blurb?: string;
  /** Extra setup guidance shown in the connector editor. */
  setup?: string;
  docs?: { href: string; text: string };
}

const BRANDS: Record<string, PlatformBrand> = {
  DiscordWH: {
    label: 'Discord',
    icon: 'bi-discord',
    color: '#5865F2',
    blurb: 'platforms.DiscordWH.blurb',
    docs: {
      href: 'https://support.discord.com/hc/en-us/articles/228383668-Intro-to-Webhooks',
      text: 'platforms.DiscordWH.docs',
    },
  },
  Telegram: {
    label: 'Telegram',
    icon: 'bi-telegram',
    color: '#26A5E4',
    blurb: 'platforms.Telegram.blurb',
    setup: 'platforms.Telegram.setup',
  },
  BlueSky: {
    label: 'Bluesky',
    icon: 'bi-bluesky',
    color: '#0085FF',
    blurb: 'platforms.BlueSky.blurb',
  },
  Tumblr: {
    label: 'Tumblr',
    icon: 'bi-postcard-fill',
    color: '#36465D',
    darkColor: '#8a9bb8',
    blurb: 'platforms.Tumblr.blurb',
    setup: 'platforms.Tumblr.setup',
  },
  FurAffinity: {
    label: 'FurAffinity',
    icon: 'bi-palette-fill',
    color: '#2e3b4f',
    darkColor: '#8fa3c2',
    blurb: 'platforms.FurAffinity.blurb',
    setup: 'platforms.FurAffinity.setup',
    docs: {
      href: 'https://www.furaffinity.net/login/',
      text: 'platforms.FurAffinity.docs',
    },
  },
  X: {
    label: 'X',
    icon: 'bi-twitter-x',
    color: '#14171a',
    darkColor: '#e7e9ea',
    blurb: 'platforms.X.blurb',
    setup: 'platforms.X.setup',
  },
  Toyhouse: {
    label: 'Toyhouse',
    icon: 'bi-house-heart-fill',
    color: '#5b8def',
    blurb: 'platforms.Toyhouse.blurb',
    setup: 'platforms.Toyhouse.setup',
    docs: {
      href: 'https://toyhou.se/~account/login',
      text: 'platforms.Toyhouse.docs',
    },
  },
  Kofi: {
    label: 'Ko-fi',
    icon: 'bi-cup-hot-fill',
    color: '#FF5E5B',
    blurb: 'platforms.Kofi.blurb',
    setup: 'platforms.Kofi.setup',
    docs: {
      href: 'https://ko-fi.com/account/login',
      text: 'platforms.Kofi.docs',
    },
  },
  Instagram: {
    label: 'Instagram',
    icon: 'bi-instagram',
    color: '#E1306C',
    blurb: 'platforms.Instagram.blurb',
    setup: 'platforms.Instagram.setup',
  },
  Artconomy: {
    label: 'Artconomy',
    icon: 'bi-brush-fill',
    color: '#1976D2',
    darkColor: '#64a8f0',
    blurb: 'platforms.Artconomy.blurb',
    setup: 'platforms.Artconomy.setup',
    docs: {
      href: 'https://artconomy.com/auth/login/',
      text: 'platforms.Artconomy.docs',
    },
  },
  SoFurry: {
    label: 'SoFurry',
    icon: 'bi-stars',
    color: '#e8820c',
    blurb: 'platforms.SoFurry.blurb',
    setup: 'platforms.SoFurry.setup',
  },
  Inkbunny: {
    label: 'Inkbunny',
    icon: 'bi-brush',
    color: '#5c8a2e',
    darkColor: '#8cc152',
    blurb: 'platforms.Inkbunny.blurb',
    setup: 'platforms.Inkbunny.setup',
    docs: {
      href: 'https://inkbunny.net/account.php',
      text: 'platforms.Inkbunny.docs',
    },
  },
  DeviantArt: {
    label: 'DeviantArt',
    icon: 'bi-easel-fill',
    color: '#05CC47',
    blurb: 'platforms.DeviantArt.blurb',
    setup: 'platforms.DeviantArt.setup',
  },
  LinkedIn: {
    label: 'LinkedIn',
    icon: 'bi-linkedin',
    color: '#0A66C2',
    blurb: 'platforms.LinkedIn.blurb',
    setup: 'platforms.LinkedIn.setup',
  },
  Studiofed: {
    label: 'Studiofed',
    icon: 'bi-camera-fill',
    color: '#a56d0f',
    darkColor: '#eaa950',
    blurb: 'platforms.Studiofed.blurb',
    setup: 'platforms.Studiofed.setup',
  },
};

const FALLBACK: PlatformBrand = { label: '', icon: 'bi-plug', color: '#8c57ff' };

export function brandFor(platform: string | null | undefined): PlatformBrand {
  const known = platform ? BRANDS[platform] : undefined;
  const brand: PlatformBrand = known
    ? {
        ...known,
        blurb: known.blurb && translate(known.blurb),
        setup: known.setup && translate(known.setup),
        docs: known.docs && { ...known.docs, text: translate(known.docs.text) },
      }
    : { ...FALLBACK, label: platform || translate('platforms.fallbackLabel') };
  return darkThemeActive() && brand.darkColor ? { ...brand, color: brand.darkColor } : brand;
}

/**
 * Parse a service-definition config/secure schema into field descriptors keyed by field name.
 *
 * A schema is a JSON object keyed by field name whose value is either a legacy placeholder string
 * (`""`: no metadata, so just `{ label: key }`) or a descriptor object. Order is preserved.
 * Keys starting with `$` are schema metadata (e.g. `$comment`), not fields, and are skipped.
 * Returns `{}` for a null/blank/malformed schema.
 */
export function parseFieldDescriptors(
  schema: string | null | undefined,
): Record<string, FieldDescriptor> {
  if (!schema) return {};
  let obj: unknown;
  try {
    obj = JSON.parse(schema);
  } catch {
    return {};
  }
  if (!obj || typeof obj !== 'object') return {};
  const result: Record<string, FieldDescriptor> = {};
  for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
    if (key.startsWith('$')) continue;
    result[key] =
      value && typeof value === 'object'
        ? { label: key, ...(value as Partial<FieldDescriptor>) }
        : { label: key };
  }
  return result;
}

/**
 * Validate a value against its field descriptor. Returns a human-readable error, or `null` when the
 * value is acceptable. Mirrors the server's `ConfigSchemaValidator`; empty values only trip the
 * `required` rule (length/pattern rules apply to supplied values only).
 */
export function validateField(
  descriptor: FieldDescriptor | undefined,
  value: string | null | undefined,
): string | null {
  if (!descriptor) return null;
  const trimmed = (value ?? '').trim();
  const field = descriptor.label;
  if (descriptor.required && !trimmed) return translate('validation.required', { field });
  if (!trimmed) return null;
  if (descriptor.minLength != null && trimmed.length < descriptor.minLength)
    return translate('validation.minLength', { field, min: descriptor.minLength });
  if (descriptor.maxLength != null && trimmed.length > descriptor.maxLength)
    return translate('validation.maxLength', { field, max: descriptor.maxLength });
  if (descriptor.options?.length && !descriptor.options.some((o) => o.value === trimmed))
    return descriptor.message ?? translate('validation.notAnOption', { field });
  if (descriptor.pattern) {
    try {
      if (!new RegExp(descriptor.pattern).test(trimmed))
        return descriptor.message ?? translate('validation.invalid', { field });
    } catch {
      /* invalid pattern in schema: don't block the user. */
    }
  }
  return null;
}

/** A short human summary of a platform's capabilities, e.g. for chips/tooltips. */
export interface CapabilityChip {
  label: string;
  icon: string;
  /** Whether the capability is present (for muted vs active styling). */
  on: boolean;
}

export function capabilityChips(c: Capabilities): CapabilityChip[] {
  return [
    { label: translate('platforms.chips.title'), icon: 'bi-fonts', on: c.supportsTitle },
    { label: translate('platforms.chips.media'), icon: 'bi-images', on: c.supportsMedia },
    {
      label: translate('platforms.chips.threads'),
      icon: 'bi-chat-square-text',
      on: c.supportsThreads,
    },
    {
      label: translate('platforms.chips.contentWarning'),
      icon: 'bi-eye-slash',
      on: c.supportsContentWarning,
    },
    {
      label: translate('platforms.chips.comments'),
      icon: 'bi-chat-left-text',
      on: !!c.commentWatchHours,
    },
    {
      label: c.maxContentLength
        ? translate('platforms.chips.chars', { count: c.maxContentLength })
        : translate('platforms.chips.noLimit'),
      icon: 'bi-type',
      on: true,
    },
  ];
}

/** Build a platform → capabilities lookup from the services catalogue. */
export function capabilitiesByPlatform(defs: ServiceDefinition[]): Record<string, Capabilities> {
  const map: Record<string, Capabilities> = {};
  for (const d of defs) {
    map[d.platform] = {
      supportsTitle: d.supportsTitle,
      supportsMedia: d.supportsMedia,
      supportsThreads: d.supportsThreads,
      maxContentLength: d.maxContentLength,
      supportsOAuth: d.supportsOAuth,
      supportsCookiePairing: d.supportsCookiePairing,
      supportsRating: d.supportsRating,
      requiresRating: d.requiresRating,
      supportsTags: d.supportsTags,
      requiresTags: d.requiresTags,
      // Older servers don't send minTags: a required-tags platform then needs one.
      minTags: d.minTags ?? (d.requiresTags ? 1 : 0),
      requiresMedia: d.requiresMedia,
      supportsTextOnly: d.supportsTextOnly,
      warning: d.warning ?? null,
      supportsMultipleTargets: d.supportsMultipleTargets,
      supportsContentWarning: d.supportsContentWarning,
      supportsRepost: d.supportsRepost,
      supportsDelete: d.supportsDelete,
      repostNetwork: d.repostNetwork ?? null,
      repostsByUrl: d.repostsByUrl ?? true,
      commentWatchHours: d.commentWatchHours ?? null,
    };
  }
  return map;
}

/** Capabilities for a configured connector, resolved via the catalogue (null if unknown). */
export function capabilitiesForConnector(
  connector: UserConnector,
  byPlatform: Record<string, Capabilities>,
): Capabilities | null {
  return byPlatform[connector.platform] ?? null;
}

/**
 * Formats a single author tag as `#tag`, replacing internal whitespace with `_`; mirrors the
 * server's `TemplateEngine.FormatHashtag`, used for platforms with no native tags field (see
 * {@link Capabilities.supportsTags}). Returns `''` for a blank tag.
 */
export function formatHashtag(tag: string): string {
  const trimmed = tag.trim().replace(/\s+/g, '_');
  if (!trimmed) return '';
  return trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
}

// Keep in step with TemplateEngine.BlueskyMarkdownRegex in core and MARKDOWN_REGEX in the Bluesky
// connector, which turn `[text](https://url)` and `**bold**` into facets over the visible text.
const BLUESKY_MARKDOWN =
  /\[(?<text>[^\]\n]+)\]\((?<url>https?:\/\/[^\s()]+(?:\([^\s()]*\)[^\s()]*)*)\)|\*\*(?<bold>[^*\n]+)\*\*/g;

/**
 * Length of `markdown` as `platform` counts it against its cap; mirrors the server's
 * `TemplateEngine.ContentLength`. Bluesky only counts the visible text of markdown links and bold;
 * everything else counts the text as written.
 */
export function contentLength(platform: string, markdown: string): number {
  if (platform.toLowerCase() !== 'bluesky') return markdown.length;
  return markdown.replace(
    BLUESKY_MARKDOWN,
    (_m, text?: string, _url?: string, bold?: string) => text ?? bold ?? '',
  ).length;
}

/**
 * Characters the "Sent using PostyFox" line adds on `platform`, with its separator; mirrors the
 * server's `TemplateEngine.AdvertisingLineFor`.
 */
export function advertisingLength(platform: string): number {
  const linked = ['telegram', 'discordwh', 'bluesky'].includes(platform.toLowerCase());
  const line = linked
    ? 'Sent using [PostyFox](https://postyfox.com)'
    : 'Sent using PostyFox https://postyfox.com';
  return contentLength(platform, line) + '\n\n'.length;
}

/** Result of {@link previewInlineTags}: which tags fit, and how many had to be dropped. */
export interface InlineTagsPreview {
  included: string[];
  omitted: number;
}

/**
 * Client-side estimate of which tags will fit when woven into a body as `#hashtag`s, mirroring the
 * server's `TemplateEngine.InterpolateTags` trimming so the compose form can warn before submit.
 * The server enforces the actual limit at render time; this is a best-effort preview only (some
 * platforms, e.g. Fediverse instances, only report their real cap live, at delivery).
 */
export function previewInlineTags(
  tags: string[],
  bodyLengthWithoutTags: number,
  maxContentLength: number | null,
): InlineTagsPreview {
  const hashtags = tags.map(formatHashtag).filter((t) => t.length > 0);
  if (hashtags.length === 0) return { included: [], omitted: 0 };
  if (maxContentLength == null) return { included: hashtags, omitted: 0 };

  const available = Math.max(0, maxContentLength - bodyLengthWithoutTags);
  const included: string[] = [];
  let length = 0;
  for (const tag of hashtags) {
    const added = tag.length + (included.length > 0 ? 1 : 0); // leading space between tags
    if (length + added > available) break;
    included.push(tag);
    length += added;
  }
  return { included, omitted: hashtags.length - included.length };
}
