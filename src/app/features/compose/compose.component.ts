import { HttpErrorResponse, HttpEventType } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
  viewChild,
  type ElementRef,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective, translate } from '@jsverse/transloco';
import { forkJoin, from, map, of, switchMap, type Observable } from 'rxjs';
import {
  AutomationAction,
  AutomationRequest,
  Capabilities,
  CreatePostRequest,
  ConnectorDestinationSummary,
  ContentRating,
  FocalPoint,
  MediaCheckResultItem,
  CropRegion,
  MediaFraming,
  MediaFramingMode,
  MediaLimits,
  MediaRef,
  PostContent,
  ServiceDefinition,
  Sequence,
  TagPreset,
  Template,
  TextTemplate,
  UserConnector,
} from '../../core/models/api.models';
import { AspectRange, initialCrop, intersectRanges } from '../../core/models/crop-geometry';
import {
  FieldDescriptor,
  brandFor,
  capabilitiesByPlatform,
  advertisingLength,
  contentLength,
  contentRatingOptions,
  parseFieldDescriptors,
  previewInlineTags,
  validateField,
} from '../../core/models/platforms';
import { ConnectorsService } from '../../core/services/connectors.service';
import { MediaService } from '../../core/services/media.service';
import { PostsService } from '../../core/services/posts.service';
import { ProfileService } from '../../core/services/profile.service';
import { ServicesService } from '../../core/services/services.service';
import { SequencesService } from '../../core/services/sequences.service';
import { TagPresetsService } from '../../core/services/tag-presets.service';
import { TemplatesService } from '../../core/services/templates.service';
import { TextTemplatesService } from '../../core/services/text-templates.service';
import { ToastService } from '../../core/services/toast.service';
import { CropEditorComponent } from '../../shared/components/crop-editor.component';
import { FocalPointEditorComponent } from '../../shared/components/focal-point-editor.component';
import { DescriptorFieldComponent } from '../../shared/components/descriptor-field.component';
import { EmptyStateComponent } from '../../shared/components/empty-state.component';
import { PageHeaderComponent } from '../../shared/components/page-header.component';

/** A crop range with no bounds, for framing an image no selected target constrains. */
const OPEN_RANGE: AspectRange = { min: 0, max: Number.POSITIVE_INFINITY };

interface MediaItem {
  ref: MediaRef;
  name: string;
  alt: string;
  /** Original file size in bytes (undefined for media restored from prefill history). */
  fileSize?: number;
  /** MIME type of the original file (undefined for media restored from prefill history). */
  mimeType?: string;
  /** Per-connector resize analysis from the media-check endpoint; populated after upload. */
  resizeChecks?: MediaCheckResultItem[];
  /**
   * The image a single-image platform (FurAffinity) will use when several are attached. Exactly one
   * item carries this whenever {@link mediaItems} is non-empty, enforced by {@link setDefaultMedia},
   * the upload/remove handlers, and prefill restoration.
   */
  isDefault: boolean;
  /** Upright pixel size, decoded locally at upload or looked up for prefilled media; undefined for non-images. */
  width?: number;
  height?: number;
  /** Object URL of the image, for the crop and focal point editors. Prefilled media gets one on demand. */
  previewUrl?: string;
  /** Progress of fetching {@link previewUrl} for prefilled media. */
  previewState?: 'loading' | 'failed';
  /** The author's pad/crop choice for platforms with an aspect-ratio range (issue #39). */
  framing?: MediaFraming | null;
  /** Whether the framing controls are open even though no selected platform requires them. */
  framingOpen?: boolean;
  /** Spot to keep in view where platforms crop previews; independent of {@link framing}. */
  focalPoint?: FocalPoint | null;
  focalOpen?: boolean;
}

/** Relative difference below which two image shapes count as the same (pixel rounding). */
const SHAPE_TOLERANCE = 0.01;

/** Shapes offered for pad and crop besides the first image's own. */
const SHAPE_PRESETS = [
  { ratio: 1, label: 'compose.shapeSquare' },
  { ratio: 0.8, label: 'compose.shapePortrait' },
  { ratio: 1.91, label: 'compose.shapeLandscape' },
];

/**
 * The width ÷ height Instagram, accepting `min`..`max`, receives for an image once framed. Null when
 * the size is unknown or a needed pad/crop choice isn't made.
 */
function deliveredRatio(item: MediaItem, min: number, max: number): number | null {
  if (!item.width || !item.height) return null;
  const ratio = item.width / item.height;
  if (!item.framing) return ratio >= min && ratio <= max ? ratio : null;
  const { mode, crop, aspectRatio } = item.framing;
  const framed =
    mode === MediaFramingMode.Crop
      ? crop
        ? (ratio * crop.width) / crop.height
        : ratio
      : (aspectRatio ?? ratio);
  return Math.min(max, Math.max(min, framed));
}

/**
 * One file's journey from selection through the pre-flight check to the upload itself, shown in
 * the upload tray until it either resolves into a {@link MediaItem} or is dismissed after an error.
 */
interface UploadTask {
  id: string;
  file: File;
  name: string;
  size: number;
  /** 0-100. Only meaningful once {@link status} is 'uploading'. */
  progress: number;
  status: 'checking' | 'uploading' | 'error';
  error?: string;
  /** Upright pixel size from the pre-flight decode, carried onto the {@link MediaItem}. */
  dimensions?: { width: number; height: number } | null;
}

/**
 * A single selectable posting target in the compose form. For single-destination platforms this is
 * the connector itself (`selectionId === connectorId`, legacy behaviour); for multi-target platforms
 * (Telegram) it's one of the connector's exposed destinations (`selectionId` is a
 * {@link ConnectorDestinationSummary.id}, distinct from the owning connector's id). The form always
 * submits {@link selectionId} values as `CreatePostRequest.targets`: the backend disambiguates which
 * table each id belongs to.
 */
interface SelectableTarget {
  selectionId: string;
  connectorId: string;
  platform: string;
  displayName: string;
  /** The owning connector's configured "include tags by default" choice (see {@link UserConnector}). */
  defaultIncludeTags: boolean;
  /** The owning connector's configured default content rating (see {@link UserConnector.defaultRating}). */
  defaultRating: ContentRating | null;
}

interface Variable {
  key: string;
  value: string;
}

/**
 * A selected target's per-submission platform choices, ready to render: the fields its platform
 * declares plus the values chosen for this post. FurAffinity's category/species/gender/folders and a
 * Fediverse target's content warning text are current examples: they describe the submission, not
 * the account, so they live here rather than in the connector's settings.
 */
interface TargetOptionsGroup {
  target: SelectableTarget;
  fields: { key: string; descriptor: FieldDescriptor }[];
}

/** Bootstrap's bundle (angular.json scripts) exposes its plugins on window. */
type BootstrapWindow = Window & {
  bootstrap?: { Dropdown: { getOrCreateInstance(el: Element): { hide(): void } } };
};

@Component({
  selector: 'app-compose',
  imports: [
    TranslocoDirective,
    FormsModule,
    RouterLink,
    PageHeaderComponent,
    EmptyStateComponent,
    DescriptorFieldComponent,
    CropEditorComponent,
    FocalPointEditorComponent,
  ],
  templateUrl: './compose.component.html',
  styles: `
    .picker-menu {
      width: min(26rem, calc(100vw - 2rem));
    }
    .picker-list {
      max-height: 16rem;
      overflow-y: auto;
    }
    .picker-list .dropdown-item {
      white-space: normal;
      min-width: 0;
    }
    .picker-list .text-truncate {
      max-width: 100%;
    }
    .preset-row .dropdown-item {
      flex: 1 1 auto;
    }
    .preset-tags {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem;
      margin-top: 0.15rem;
    }
  `,
})
export class ComposeComponent {
  private connectors = inject(ConnectorsService);
  private templates = inject(TemplatesService);
  private tagPresets = inject(TagPresetsService);
  private sequences = inject(SequencesService);
  private textTemplates = inject(TextTemplatesService);
  private services = inject(ServicesService);
  private posts = inject(PostsService);
  private media = inject(MediaService);
  private toast = inject(ToastService);
  private router = inject(Router);
  private profile = inject(ProfileService);

  readonly connectorList = signal<UserConnector[]>([]);
  readonly destinationList = signal<ConnectorDestinationSummary[]>([]);
  readonly templateList = signal<Template[]>([]);
  readonly tagPresetList = signal<TagPreset[]>([]);
  /** Available {{tt:name}} tokens: just for the compose hint; resolution happens server-side. */
  readonly sequenceList = signal<Sequence[]>([]);
  /** The sequence (issue #36) to attach as follow-ups, or '' for none. */
  readonly sequenceId = signal('');
  readonly textTemplateList = signal<TextTemplate[]>([]);
  /** Filter text for the text-template picker; matches name or default value. */
  readonly textTemplateFilter = signal('');
  readonly filteredTextTemplates = computed(() => {
    const q = this.textTemplateFilter().trim().toLowerCase();
    const list = [...this.textTemplateList()].sort((a, b) => a.name.localeCompare(b.name));
    return q
      ? list.filter(
          (t) => t.name.toLowerCase().includes(q) || t.defaultValue.toLowerCase().includes(q),
        )
      : list;
  });
  private readonly descriptionInput = viewChild<ElementRef<HTMLTextAreaElement>>('descInput');
  /** Caret/selection in the description when it last lost focus; null until the user has been in it. */
  private descriptionCaret: { start: number; end: number } | null = null;
  readonly catalogue = signal<ServiceDefinition[]>([]);
  brand = brandFor;
  readonly loading = signal(true);
  readonly submitting = signal(false);
  readonly savingDraft = signal(false);
  /** Set while editing an existing draft (came from the posts list "Edit"), so save/submit target it in place. */
  readonly draftId = signal<string | null>(null);
  /** A scheduled/queued post being edited: submitting replaces it instead of adding another. */
  readonly replacesPostId = signal<string | null>(null);

  // form state
  readonly selectedTargets = signal<Set<string>>(new Set());
  readonly title = signal('');
  readonly description = signal('');
  readonly tags = signal('');
  /** Which tag preset is selected in the "load a tag preset" dropdown; not submitted, just a UI aid. */
  readonly tagPresetId = signal('');
  /** Filter text for the tag-preset picker; matches preset name or any of its tags. */
  readonly tagPresetFilter = signal('');
  readonly filteredTagPresets = computed(() => {
    const q = this.tagPresetFilter().trim().toLowerCase();
    const list = [...this.tagPresetList()].sort((a, b) => a.name.localeCompare(b.name));
    return q
      ? list.filter(
          (p) =>
            p.name.toLowerCase().includes(q) || p.tags.some((t) => t.toLowerCase().includes(q)),
        )
      : list;
  });
  /** Name typed into "save current tags as a preset". */
  readonly newPresetName = signal('');
  readonly savingPreset = signal(false);
  /** The existing preset a save would overwrite (same name, case-insensitive), if any. */
  readonly presetNameMatch = computed(() => {
    const name = this.newPresetName().trim().toLowerCase();
    return name ? (this.tagPresetList().find((p) => p.name.toLowerCase() === name) ?? null) : null;
  });
  readonly templateId = signal('');
  readonly variables = signal<Variable[]>([]);
  readonly mediaItems = signal<MediaItem[]>([]);
  /** Files currently being pre-flight-checked or uploaded; removed once each resolves into a MediaItem. */
  readonly uploadTasks = signal<UploadTask[]>([]);
  /** Most recent media-check result per connector id, refreshed on every file selected. */
  readonly mediaLimitsByConnector = signal<Record<string, MediaCheckResultItem>>({});
  /** The gateway's configured upload cap, fetched once at startup; null until loaded (or unconfigured). */
  readonly mediaLimits = signal<MediaLimits | null>(null);
  readonly uploading = computed(() =>
    this.uploadTasks().some((t) => t.status === 'checking' || t.status === 'uploading'),
  );
  readonly scheduleEnabled = signal(false);
  readonly postAt = signal('');
  /** Per-submission platform choices, keyed by connector id then field name. */
  readonly targetOptions = signal<Record<string, Record<string, string>>>({});
  /** Per-target "include tags" choice, keyed by selection id. Absent ⇒ include (the default). */
  readonly targetIncludeTags = signal<Record<string, boolean>>({});
  /**
   * Per-target content rating, keyed by selection id. A key present with a `null` value means the
   * author explicitly cleared the connector's own default for this post; an absent key means
   * "untouched", so the connector's default (if any) still shows in the picker.
   */
  readonly targetRating = signal<Record<string, ContentRating | null>>({});
  readonly ratingOptions = contentRatingOptions;
  /**
   * Per-target post-delivery automation choice (issue #323), keyed by selection id: at most one rule
   * per target in this form. Absent/null means "no automation for this target".
   */
  readonly targetAutomation = signal<Record<string, AutomationRequest | null>>({});
  /**
   * Other accounts that repost a target, keyed by selection id, then by the reposting connector's id,
   * with each one's delay in minutes.
   */
  readonly targetReposters = signal<Record<string, Record<string, number>>>({});
  readonly automationAction = AutomationAction;
  readonly framingMode = MediaFramingMode;

  readonly enabledConnectors = computed(() => this.connectorList().filter((c) => c.enabled));
  readonly capsByPlatform = computed(() => capabilitiesByPlatform(this.catalogue()));

  /**
   * The full set of choosable posting targets: single-destination connectors as-is, plus each
   * exposed destination of multi-target connectors (Telegram) in place of the raw connector: a
   * multi-target connector is never itself directly selectable.
   */
  readonly selectableTargets = computed<SelectableTarget[]>(() => {
    const caps = this.capsByPlatform();
    const singles = this.enabledConnectors()
      .filter((c) => !caps[c.platform]?.supportsMultipleTargets)
      .map((c): SelectableTarget => ({
        selectionId: c.id,
        connectorId: c.id,
        platform: c.platform,
        displayName: c.displayName,
        defaultIncludeTags: c.defaultIncludeTags,
        defaultRating: c.defaultRating,
      }));
    const connectorsById = new Map(this.connectorList().map((c) => [c.id, c]));
    const destinations = this.destinationList().map((d): SelectableTarget => ({
      selectionId: d.id,
      connectorId: d.connectorId,
      platform: d.platform,
      displayName: `${d.connectorDisplayName} — ${d.name}`,
      defaultIncludeTags: connectorsById.get(d.connectorId)?.defaultIncludeTags ?? true,
      defaultRating: connectorsById.get(d.connectorId)?.defaultRating ?? null,
    }));
    return [...singles, ...destinations];
  });

  /** Enabled multi-target connectors (Telegram) with nothing exposed yet: nudge to configure them. */
  readonly unconfiguredMultiTargetConnectors = computed(() => {
    const caps = this.capsByPlatform();
    const exposedConnectorIds = new Set(this.destinationList().map((d) => d.connectorId));
    return this.enabledConnectors().filter(
      (c) => caps[c.platform]?.supportsMultipleTargets && !exposedConnectorIds.has(c.id),
    );
  });

  readonly selectedConnectors = computed(() =>
    this.selectableTargets().filter((t) => this.selectedTargets().has(t.selectionId)),
  );

  /**
   * Per-platform descriptors for per-submission choices, parsed once from the catalogue. Keyed by
   * platform because that is what declares them; the values are chosen per connector.
   */
  private readonly postOptionFields = computed<
    Record<string, { key: string; descriptor: FieldDescriptor }[]>
  >(() => {
    const byPlatform: Record<string, { key: string; descriptor: FieldDescriptor }[]> = {};
    for (const def of this.catalogue()) {
      if (!def.postOptionsSchema) continue;
      const descriptors = parseFieldDescriptors(def.postOptionsSchema);
      const fields = Object.entries(descriptors).map(([key, descriptor]) => ({ key, descriptor }));
      if (fields.length) byPlatform[def.platform] = fields;
    }
    return byPlatform;
  });

  /** One section per selected target whose platform takes per-submission choices. */
  readonly targetOptionGroups = computed<TargetOptionsGroup[]>(() => {
    const byPlatform = this.postOptionFields();
    return this.selectedConnectors()
      .filter((t) => byPlatform[t.platform])
      .map((target) => ({ target, fields: byPlatform[target.platform] }));
  });

  /** `selectionId::fieldName` → validation message, mirroring the server's schema enforcement. */
  readonly targetOptionErrors = computed<Record<string, string>>(() => {
    const errors: Record<string, string> = {};
    for (const group of this.targetOptionGroups())
      for (const field of group.fields) {
        const err = validateField(
          field.descriptor,
          this.targetOptions()[group.target.selectionId]?.[field.key],
        );
        if (err) errors[`${group.target.selectionId}::${field.key}`] = err;
      }
    return errors;
  });

  /** The author's current rating choice for a target: their override, else the connector's own default. */
  ratingFor(target: SelectableTarget): ContentRating | null {
    const overrides = this.targetRating();
    return target.selectionId in overrides ? overrides[target.selectionId] : target.defaultRating;
  }

  setRating(selectionId: string, value: ContentRating | null): void {
    this.targetRating.update((all) => ({ ...all, [selectionId]: value }));
  }

  /** One row per selected target whose platform can represent a rating, with the author's current choice. */
  readonly ratingByTarget = computed(() => {
    const caps = this.capsByPlatform();
    return this.selectedConnectors()
      .filter((t) => caps[t.platform]?.supportsRating)
      .map((target) => ({
        target,
        required: this.requires(caps[target.platform], 'requiresRating'),
        rating: this.ratingFor(target),
      }));
  });

  /** A required tags/rating flag, waived for a text-only post on a platform that supports one. */
  private requires(
    caps: Capabilities | undefined,
    flag: 'requiresRating' | 'requiresTags',
  ): boolean {
    if (!caps?.[flag]) return false;
    return this.mediaItems().length > 0 || !caps.supportsTextOnly;
  }

  /** Selected targets whose platform requires a rating but won't be getting one. */
  readonly ratingRequiredIssues = computed(() =>
    this.ratingByTarget()
      .filter((row) => row.required && row.rating == null)
      .map((row) => row.target.displayName),
  );

  readonly furAffinitySelected = computed(() =>
    this.selectedConnectors().some((c) => c.platform === 'FurAffinity'),
  );

  readonly deviantArtSelected = computed(() =>
    this.selectedConnectors().some((c) => c.platform === 'DeviantArt'),
  );
  readonly artconomySelected = computed(() =>
    this.selectedConnectors().some((c) => c.platform === 'Artconomy'),
  );

  /** The author's current automation choice for a target, or null if they haven't set one. */
  automationFor(target: SelectableTarget): AutomationRequest | null {
    return this.targetAutomation()[target.selectionId] ?? null;
  }

  setAutomationAction(selectionId: string, action: AutomationAction | null): void {
    this.targetAutomation.update((all) => ({
      ...all,
      [selectionId]:
        action == null ? null : { action, delayHours: all[selectionId]?.delayHours ?? 6 },
    }));
  }

  setAutomationDelay(selectionId: string, delayHours: number): void {
    this.targetAutomation.update((all) => {
      const current = all[selectionId];
      return current ? { ...all, [selectionId]: { ...current, delayHours } } : all;
    });
  }

  setReposter(selectionId: string, connectorId: string, on: boolean): void {
    this.targetReposters.update((all) => {
      const chosen = { ...all[selectionId] };
      if (on) chosen[connectorId] = 5;
      else delete chosen[connectorId];
      return { ...all, [selectionId]: chosen };
    });
  }

  setReposterDelay(selectionId: string, connectorId: string, minutes: number): void {
    this.targetReposters.update((all) => ({
      ...all,
      [selectionId]: { ...all[selectionId], [connectorId]: minutes },
    }));
  }

  /** One row per selected target whose platform supports at least one automation action. */
  readonly automationByTarget = computed(() => {
    const caps = this.capsByPlatform();
    const reposters = this.targetReposters();
    return this.selectedConnectors()
      .filter((t) => caps[t.platform]?.supportsRepost || caps[t.platform]?.supportsDelete)
      .map((target) => {
        const network = caps[target.platform]?.repostNetwork;
        const chosen = reposters[target.selectionId] ?? {};
        return {
          target,
          canRepost: caps[target.platform]?.supportsRepost ?? false,
          canDelete: caps[target.platform]?.supportsDelete ?? false,
          rule: this.automationFor(target),
          // The user's other accounts on the same network, each with its delay if chosen.
          reposters: network
            ? this.enabledConnectors()
                .filter(
                  (c) =>
                    c.id !== target.connectorId &&
                    caps[c.platform]?.supportsRepost &&
                    caps[c.platform]?.repostNetwork === network &&
                    (caps[c.platform]?.repostsByUrl !== false || c.platform === target.platform),
                )
                .map((connector) => ({ connector, minutes: chosen[connector.id] ?? null }))
            : [],
        };
      });
  });

  /** Selected targets with an automation chosen but no positive delay set. */
  readonly automationDelayIssues = computed(() =>
    this.automationByTarget()
      .filter(
        (row) =>
          (row.rule != null && !(row.rule!.delayHours > 0)) ||
          row.reposters.some((r) => r.minutes != null && !(r.minutes > 0)),
      )
      .map((row) => row.target.displayName),
  );

  /** The author's tags, parsed the same way as {@link buildBody} builds the request. */
  readonly parsedTags = computed(() =>
    this.tags()
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean),
  );

  /** How many distinct tags count toward a platform's minimum: intake ignores case-only duplicates. */
  readonly distinctTagCount = computed(
    () => new Set(this.parsedTags().map((t) => t.toLowerCase())).size,
  );

  /** Whether tags are currently switched on for a target (defaults to its connector's own setting when unset). */
  includeTagsFor(target: SelectableTarget): boolean {
    return this.targetIncludeTags()[target.selectionId] ?? target.defaultIncludeTags;
  }

  setIncludeTags(selectionId: string, value: boolean): void {
    this.targetIncludeTags.update((all) => ({ ...all, [selectionId]: value }));
  }

  /**
   * One row per selected target describing how tags reach it: whether it has a native tags field,
   * whether tags are required, the author's current include/exclude choice (forced on when
   * required), and, for platforms with no native field, a preview of which tags will fit inline.
   */
  readonly tagsByTarget = computed(() => {
    const caps = this.capsByPlatform();
    const tags = this.parsedTags();
    const description = this.description();
    const hasPlaceholder = /\{tags\}/.test(description);
    return this.selectedConnectors().map((target) => {
      const c = caps[target.platform];
      const supportsTags = c?.supportsTags ?? true;
      const requiresTags = this.requires(c, 'requiresTags');
      const minTags = requiresTags ? Math.max(c?.minTags ?? 1, 1) : 0;
      const includeTags = requiresTags || this.includeTagsFor(target);
      let preview: { included: string[]; omitted: number } | null = null;
      if (!supportsTags && includeTags && tags.length > 0) {
        const length = contentLength(target.platform, description);
        // "\n\n" separator when appended rather than interpolated
        const baseLength = hasPlaceholder ? length - '{tags}'.length : length + 2;
        const max = c?.maxContentLength ?? null;
        const room = max === null ? null : max - this.advertisingCost(target.platform, max);
        preview = previewInlineTags(tags, Math.max(0, baseLength), room);
      }
      return { target, supportsTags, requiresTags, minTags, includeTags, preview };
    });
  });

  /** Selected targets whose platform requires more tags than the post has. */
  readonly tagsRequiredIssues = computed(() => {
    const count = this.distinctTagCount();
    return this.tagsByTarget()
      .filter((row) => count < row.minTags)
      .map((row) => row.target.displayName);
  });

  /** Selected targets whose platform requires at least one media attachment but won't be getting one. */
  readonly mediaRequiredIssues = computed(() => {
    const caps = this.capsByPlatform();
    const hasMedia = this.mediaItems().length > 0;
    if (hasMedia) return [];
    return this.selectedConnectors()
      .filter((t) => caps[t.platform]?.requiresMedia)
      .map((t) => t.displayName);
  });

  /** Requirements FurAffinity enforces at delivery time, surfaced before the post is queued. */
  readonly furAffinityIssues = computed(() => {
    if (!this.furAffinitySelected()) return [];
    const issues: string[] = [];
    if (!this.title().trim()) issues.push(translate('compose.issueAddTitle'));
    else if (this.title().trim().length > 60)
      issues.push(translate('compose.issueTitleMax', { max: 60 }));
    // The generic "requires a rating" check (ratingRequiredIssues) covers this for every selected
    // FurAffinity target, so it isn't duplicated here.

    const media = this.mediaItems();
    // With no image FurAffinity posts a journal, which takes only a title and text.
    if (media.length > 0) {
      // FurAffinity's gallery form takes exactly one file. When several are attached (for platforms
      // that support multiple images), it uses the author's chosen default image and drops the rest.
      const item = media.find((m) => m.isDefault) ?? media[0];
      const contentType = (item.mimeType || item.ref.contentType).toLowerCase();
      // A video is caught by videoUnsupportedTargets, or sent as a GIF when opted in (issue #40).
      if (
        !contentType.startsWith('video/') &&
        !['image/jpeg', 'image/jpg', 'image/png', 'image/gif'].includes(contentType)
      ) {
        issues.push(translate('compose.issueFaImageType'));
      }
      if (
        contentType === 'image/gif' &&
        item.fileSize != null &&
        item.fileSize > 10 * 1024 * 1024
      ) {
        issues.push(translate('compose.issueFaGifSize'));
      }

      const validTags = this.tags()
        .split(',')
        .map((tag) => tag.trim().replace(/\s+/g, '_'))
        .filter((tag) => tag.length >= 3);
      if (validTags.length < 3) issues.push(translate('compose.issueFaTags'));
    }
    return issues;
  });

  /**
   * Requirements Artconomy enforces at delivery time, surfaced before the post is queued. The tag
   * minimum and rating are covered by the generic checks (minTags, ratingRequiredIssues).
   */
  readonly artconomyIssues = computed(() => {
    if (!this.artconomySelected()) return [];
    const issues: string[] = [];
    const title = this.title().trim();
    const media = this.mediaItems();
    // With no image Artconomy posts a journal, whose subject allows more characters.
    const maxTitle = media.length > 0 ? 100 : 150;
    if (!title && media.length === 0) issues.push(translate('compose.issueJournalTitle'));
    else if (title.length > maxTitle)
      issues.push(translate('compose.issueTitleMax', { max: maxTitle }));
    if (media.length > 1) issues.push(translate('compose.issueArtconomySingleImage'));
    if (media.length === 1) {
      const contentType = (media[0].mimeType || media[0].ref.contentType).toLowerCase();
      // A video is caught by videoUnsupportedTargets, or sent as a GIF when opted in (issue #40).
      if (
        !contentType.startsWith('video/') &&
        !['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp'].includes(contentType)
      )
        issues.push(translate('compose.issueArtconomyImageType'));
    }
    return issues;
  });

  /**
   * Requirements DeviantArt enforces at delivery time, surfaced before the post is queued. Required
   * media and rating are covered by the generic checks.
   */
  readonly deviantArtIssues = computed(() => {
    if (!this.deviantArtSelected()) return [];
    const issues: string[] = [];
    const media = this.mediaItems();
    if (media.length > 0) {
      // A Sta.sh upload is one file: the author's chosen default image, the rest are dropped.
      const item = media.find((m) => m.isDefault) ?? media[0];
      const contentType = (item.mimeType || item.ref.contentType).toLowerCase();
      // A video is caught by videoUnsupportedTargets, or sent as a GIF when opted in (issue #40).
      if (
        !contentType.startsWith('video/') &&
        !['image/jpeg', 'image/jpg', 'image/png', 'image/gif'].includes(contentType)
      )
        issues.push(translate('compose.issueDaImageType'));
    }
    return issues;
  });

  /** Tightest character limit across selected targets, live for threads (null → no limit applies). */
  readonly effectiveMaxLength = computed<number | null>(() => {
    const limits = this.lengthsByTarget().map((row) => row.max);
    return limits.length ? Math.min(...limits) : null;
  });

  /** Each selected target with a character cap, and the description's length as that platform counts it. */
  private readonly lengthsByTarget = computed(() => {
    const caps = this.capsByPlatform();
    const description = this.description();
    const live = this.liveMaxLengths();
    return this.selectedConnectors().flatMap((c) => {
      const threaded = this.threaded(c);
      // A thread splits at the live cap where one is known, as the server does.
      const max = (threaded ? live[c.connectorId] : null) ?? caps[c.platform]?.maxContentLength;
      return typeof max === 'number'
        ? [{ target: c, max, length: contentLength(c.platform, description), threaded }]
        : [];
    });
  });

  /**
   * Live character caps for connectors posting as a thread, keyed by connector id: the server splits
   * at the instance's own limit where one is reported (Fediverse), so the preview counts against it
   * too. Null when none was reported or the lookup failed, leaving the platform's static cap.
   */
  private readonly liveMaxLengths = signal<Record<string, number | null>>({});
  private readonly liveMaxLengthRequested = new Set<string>();

  private readonly fetchLiveMaxLengths = effect(() => {
    for (const target of this.selectedConnectors()) {
      if (!this.threaded(target) || this.liveMaxLengthRequested.has(target.connectorId)) continue;
      const id = target.connectorId;
      this.liveMaxLengthRequested.add(id);
      this.connectors.limits(id).subscribe({
        next: (l) => this.liveMaxLengths.update((all) => ({ ...all, [id]: l.maxContentLength })),
        error: () => this.liveMaxLengths.update((all) => ({ ...all, [id]: null })),
      });
    }
  });

  /** Whether the author chose to split an over-long post into a thread on this target (the "Thread" post option). */
  private threaded(target: { platform: string; selectionId: string }): boolean {
    return (
      !!this.capsByPlatform()[target.platform]?.supportsThreads &&
      this.targetOptions()[target.selectionId]?.['Thread'] === 'split'
    );
  }

  /** Display names of selected targets the server will post as a thread, the description being over their cap. */
  readonly threadTargets = computed(() =>
    this.lengthsByTarget()
      .filter((row) => row.threaded && row.length > row.max)
      .map((row) => row.target.displayName),
  );

  /** Length shown against {@link effectiveMaxLength}: as counted by the platform with the tightest cap. */
  readonly descriptionLength = computed(() => {
    const tightest = this.lengthsByTarget().reduce<{ max: number; length: number } | null>(
      (best, row) => (best == null || row.max < best.max ? row : best),
      null,
    );
    return tightest?.length ?? this.description().length;
  });
  readonly overLimit = computed(() => {
    return this.lengthsByTarget().some((row) => !row.threaded && row.length > row.max);
  });

  /** Whether the author's posts carry the "Sent using PostyFox" line. */
  readonly includeAdvertisingLine = signal(false);

  /** Selected targets the server leaves the "Sent using PostyFox" line off, as it would exceed their cap. */
  readonly advertisingDropped = computed(
    () =>
      this.selectedConnectors().some((t) => {
        const max = this.capsByPlatform()[t.platform]?.maxContentLength;
        if (typeof max !== 'number') return false;
        const length = this.authoredLength(t.platform);
        return length <= max && this.advertisingCost(t.platform, max) === 0;
      }) && this.includeAdvertisingLine(),
  );

  /** Description length as `platform` counts it, without any `{tags}` token. */
  private authoredLength(platform: string): number {
    return contentLength(platform, this.description().replace(/\{tags\}/g, ''));
  }

  /** Room the "Sent using PostyFox" line takes on a platform: none when it's off or wouldn't fit. */
  private advertisingCost(platform: string, max: number): number {
    if (!this.includeAdvertisingLine()) return 0;
    const cost = advertisingLength(platform);
    return this.authoredLength(platform) + cost > max ? 0 : cost;
  }

  /** Selected targets that will drop attached media (platform doesn't support it). */
  readonly mediaUnsupportedTargets = computed(() => {
    if (this.mediaItems().length === 0) return [];
    const caps = this.capsByPlatform();
    return this.selectedConnectors().filter(
      (c) => caps[c.platform] && !caps[c.platform].supportsMedia,
    );
  });

  /**
   * Selected targets that take no video (issue #40) but would be sent one: their reported formats
   * include no video type and the author hasn't picked "Convert to GIF" for them. A single-file
   * platform sends only its default item, so only that one counts there.
   */
  readonly videoUnsupportedTargets = computed(() => {
    const items = this.mediaItems();
    if (items.length === 0) return [];
    const limits = this.mediaLimitsByConnector();
    const isVideo = (m: (typeof items)[number]) =>
      (m.mimeType || m.ref.contentType).toLowerCase().startsWith('video/');
    return this.selectedConnectors().filter((t) => {
      const l = limits[t.connectorId];
      if (!l?.supportedMimeTypes || l.supportedMimeTypes.some((m) => m.startsWith('video/')))
        return false;
      if (this.targetOptions()[t.selectionId]?.['VideoAsGif'] === 'true') return false;
      const sent =
        l.maxMediaAttachments === 1 ? [items.find((m) => m.isDefault) ?? items[0]] : items;
      return sent.some(isVideo);
    });
  });

  /** Selected targets that will resize at least one attached media item before delivery. */
  readonly mediaResizeTargets = computed(() => {
    const items = this.mediaItems();
    if (items.length === 0) return [];
    const selectedConnectorIds = new Set(this.selectedConnectors().map((t) => t.connectorId));
    const resizingIds = new Set<string>();
    for (const item of items) {
      for (const check of item.resizeChecks ?? []) {
        if (selectedConnectorIds.has(check.connectorId) && check.willResize) {
          resizingIds.add(check.connectorId);
        }
      }
    }
    return this.selectedConnectors().filter((t) => resizingIds.has(t.connectorId));
  });

  /**
   * Selected targets whose attachment cap is smaller than the number of images currently attached —
   * the platform is sent only the first {@link MediaCheckResultItem.maxMediaAttachments} of them and
   * silently drops the rest, so this is surfaced before submit rather than after.
   */
  readonly mediaAttachmentLimitTargets = computed(() => {
    const count = this.mediaItems().length;
    if (count === 0) return [];
    const limits = this.mediaLimitsByConnector();
    return this.selectedConnectors().filter((t) => {
      const max = limits[t.connectorId]?.maxMediaAttachments;
      return max != null && count > max;
    });
  });

  /**
   * Per attached item (same order as {@link mediaItems}), the selected targets whose aspect-ratio
   * range the image falls outside (issue #39), and the range a crop must stay inside to suit every
   * selected target that has one. Items with unknown dimensions have no targets.
   */
  readonly framingInfo = computed(() => {
    const limits = this.mediaLimitsByConnector();
    const ranged = this.selectedConnectors().flatMap((target) => {
      const l = limits[target.connectorId];
      if (l?.imageMinAspectRatio == null && l?.imageMaxAspectRatio == null) return [];
      const range: AspectRange = {
        min: l.imageMinAspectRatio ?? 0,
        max: l.imageMaxAspectRatio ?? Number.POSITIVE_INFINITY,
      };
      return [{ target, range }];
    });
    const cropRange = intersectRanges(ranged.map((r) => r.range));
    return this.mediaItems().map((item) => {
      const ratio = item.width && item.height ? item.width / item.height : null;
      const targets =
        ratio === null
          ? []
          : ranged
              .filter(({ range }) => ratio < range.min || ratio > range.max)
              .map((r) => r.target);
      return { targets, cropRange };
    });
  });

  /** Names of images a selected target can't accept as-is and the author hasn't framed yet. */
  readonly framingIssues = computed(() => {
    const info = this.framingInfo();
    return this.mediaItems()
      .filter((item, i) => info[i]?.targets.length && !item.framing)
      .map((item) => item.name);
  });

  /**
   * The shape (width ÷ height) Instagram will receive for each attached item, after pad/crop. Null when
   * it isn't selected, or it's a single image, which keeps its own shape.
   */
  private readonly carouselShapes = computed(() => {
    const target = this.selectedConnectors().find((t) => t.platform === 'Instagram');
    const items = this.mediaItems();
    if (!target || items.length < 2) return null;
    const limits = this.mediaLimitsByConnector()[target.connectorId];
    const min = limits?.imageMinAspectRatio ?? 0;
    const max = limits?.imageMaxAspectRatio ?? Number.POSITIVE_INFINITY;
    return items.map((item) => deliveredRatio(item, min, max));
  });

  /**
   * Images Instagram will crop again: it cuts every carousel image to the first one's shape. Null when
   * the shapes match, or while the first item's shape is unknown (a video, or an image still awaiting
   * its pad/crop choice).
   */
  readonly carouselMismatch = computed(() => {
    const shapes = this.carouselShapes();
    const first = shapes?.[0];
    if (!shapes || !first) return null;
    const items = this.mediaItems();
    const files = items
      .filter((_, i) => {
        const shape = shapes[i];
        return shape !== null && Math.abs(shape / first - 1) > SHAPE_TOLERANCE;
      })
      .map((item) => item.name);
    return files.length ? { first: items[0].name, files } : null;
  });

  /** Selected targets that ignore the title (platform doesn't support one). */
  readonly titleIgnoredTargets = computed(() => {
    if (!this.title().trim()) return [];
    const caps = this.capsByPlatform();
    return this.selectedConnectors().filter(
      (c) => caps[c.platform] && !caps[c.platform].supportsTitle,
    );
  });

  readonly canSubmit = computed(
    () =>
      this.selectedTargets().size > 0 &&
      this.ratingRequiredIssues().length === 0 &&
      this.furAffinityIssues().length === 0 &&
      this.artconomyIssues().length === 0 &&
      this.deviantArtIssues().length === 0 &&
      this.videoUnsupportedTargets().length === 0 &&
      this.tagsRequiredIssues().length === 0 &&
      this.mediaRequiredIssues().length === 0 &&
      this.framingIssues().length === 0 &&
      this.automationDelayIssues().length === 0 &&
      Object.keys(this.targetOptionErrors()).length === 0 &&
      !this.submitting() &&
      !this.uploading() &&
      !this.savingDraft(),
  );

  /** Drafts are deliberately unvalidated: that's the point of saving one before it's ready. */
  readonly canSaveDraft = computed(
    () => !this.submitting() && !this.uploading() && !this.savingDraft(),
  );

  private destroyed = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      for (const { previewUrl } of this.mediaItems())
        if (previewUrl) URL.revokeObjectURL(previewUrl);
    });

    // "Post again" (history) and "Edit" (drafts, pending posts) hand us the original content via
    // router state. Editing a draft sets draftId, so saving/publishing target the same post; editing a
    // pending post sets replacesPostId, so submitting swaps the original for this one.
    const state = (this.router.getCurrentNavigation()?.extras.state ??
      (typeof history !== 'undefined' ? history.state : null)) as {
      prefill?: PostContent;
      draftId?: string;
      replacesPostId?: string;
    } | null;
    const prefill = state?.prefill;
    if (state?.draftId) this.draftId.set(state.draftId);
    if (state?.replacesPostId) this.replacesPostId.set(state.replacesPostId);

    forkJoin({
      connectors: this.connectors.list(),
      destinations: this.connectors.listAllDestinations(),
      templates: this.templates.list(),
      tagPresets: this.tagPresets.list(),
      textTemplates: this.textTemplates.list(),
      sequences: this.sequences.list(),
      catalogue: this.services.list(),
    }).subscribe({
      next: ({
        connectors,
        destinations,
        templates,
        tagPresets,
        textTemplates,
        sequences,
        catalogue,
      }) => {
        this.connectorList.set(connectors);
        this.destinationList.set(destinations);
        this.templateList.set(templates);
        this.tagPresetList.set(tagPresets);
        this.textTemplateList.set(textTemplates);
        this.sequenceList.set(sequences);
        this.catalogue.set(catalogue);
        this.loading.set(false);
        if (prefill) this.applyPrefill(prefill);
      },
      error: () => {
        this.toast.error(translate('compose.couldNotLoadCompose'));
        this.loading.set(false);
      },
    });

    // Best-effort: without it, compose just can't allow for the "Sent using PostyFox" line.
    this.profile.getSettings().subscribe({
      next: (s) => this.includeAdvertisingLine.set(s.includeAdvertisingLine),
      error: () => undefined,
    });

    // Fetched separately (not in the forkJoin above): best-effort, and shouldn't block the rest of
    // the form loading if it fails — an unset limit just means no client-side cap is enforced.
    this.media.getLimits().subscribe({
      next: (limits) => this.mediaLimits.set(limits),
      error: () => {
        /* no client-side upload cap if this fails to load */
      },
    });
  }

  /** Loads a saved tag preset's tags into the tags field, replacing whatever is there. */
  applyTagPreset(id: string): void {
    this.tagPresetId.set(id);
    if (!id) return;
    const preset = this.tagPresetList().find((p) => p.id === id);
    if (preset) this.tags.set(preset.tags.join(', '));
  }

  /** Adds a preset's tags to the ones already entered, skipping any already there (case-insensitive). */
  addTagPreset(id: string): void {
    const preset = this.tagPresetList().find((p) => p.id === id);
    if (!preset) return;
    const current = this.parsedTags();
    const seen = new Set(current.map((t) => t.toLowerCase()));
    const merged = [...current];
    for (const tag of preset.tags) {
      if (!seen.has(tag.toLowerCase())) {
        seen.add(tag.toLowerCase());
        merged.push(tag);
      }
    }
    this.tags.set(merged.join(', '));
  }

  /**
   * Saves the current tags as a preset. A name matching an existing preset updates that preset
   * rather than creating a second one with the same name.
   */
  saveTagPreset(): void {
    const name = this.newPresetName().trim();
    const tags = this.parsedTags();
    if (!name || !tags.length || this.savingPreset()) return;
    const existing = this.presetNameMatch();
    this.savingPreset.set(true);
    this.tagPresets.upsert({ id: existing?.id ?? null, name, tags }).subscribe({
      next: (saved) => {
        this.tagPresetList.update((list) => [...list.filter((p) => p.id !== saved.id), saved]);
        this.tagPresetId.set(saved.id);
        this.newPresetName.set('');
        this.savingPreset.set(false);
        this.toast.success(
          translate(existing ? 'compose.tagPresetUpdated' : 'compose.tagPresetSaved', {
            name: saved.name,
          }),
        );
      },
      error: () => {
        this.savingPreset.set(false);
        this.toast.error(translate('compose.couldNotSaveTagPreset'));
      },
    });
  }

  /** Resets the preset filter and focuses its search box (if shown) each time the menu opens. */
  onTagPresetMenuShown(dropdown: HTMLElement): void {
    this.tagPresetFilter.set('');
    dropdown.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
  }

  /**
   * Inserts a `{{tt:name}}` reference at the description's cursor (or appends it if the field hasn't
   * been focused). Resolution (per-connector override, else the template's default, else blank)
   * happens server-side at delivery, not here.
   */
  insertTextTemplate(name: string): void {
    const token = `{{tt:${name}}}`;
    const current = this.description();
    const el = this.descriptionInput()?.nativeElement;
    const start = Math.min(this.descriptionCaret?.start ?? current.length, current.length);
    const end = Math.min(this.descriptionCaret?.end ?? current.length, current.length);
    const before = current.slice(0, start);
    const after = current.slice(end);
    const lead = before && !/\s$/.test(before) ? ' ' : '';
    // Separate from a following word, but not from punctuation ("{{tt:x}}!").
    const trail = /^[\p{L}\p{N}]/u.test(after) ? ' ' : '';
    this.description.set(`${before}${lead}${token}${trail}${after}`);
    this.textTemplateFilter.set('');
    const caret = before.length + lead.length + token.length;
    this.descriptionCaret = { start: caret, end: caret };
    if (el) {
      // Wait for ngModel to write the new value before restoring focus and the caret.
      setTimeout(() => {
        el.focus();
        el.setSelectionRange(caret, caret);
      });
    }
  }

  rememberDescriptionCaret(el: HTMLTextAreaElement): void {
    this.descriptionCaret = { start: el.selectionStart, end: el.selectionEnd };
  }

  /** Enter in the picker's filter: inserts the only remaining match and closes the menu. */
  insertSingleMatch(toggle: HTMLElement): void {
    const matches = this.filteredTextTemplates();
    if (matches.length !== 1) return;
    this.insertTextTemplate(matches[0].name);
    (window as BootstrapWindow).bootstrap?.Dropdown.getOrCreateInstance(toggle).hide();
  }

  /** Resets the picker filter and focuses its search box each time the menu opens. */
  onTextTemplateMenuShown(filter: HTMLInputElement | null): void {
    this.textTemplateFilter.set('');
    filter?.focus();
  }

  /**
   * Re-seeds the form from a past post. Only re-ticks targets that still exist and are enabled.
   * Editing a draft or pending post ({@link draftId} / {@link replacesPostId} set) also restores its
   * schedule. Unlike "post again", it hasn't been sent yet, so a future schedule is still meaningful.
   */
  private applyPrefill(content: PostContent): void {
    const available = new Set(this.selectableTargets().map((t) => t.selectionId));
    this.selectedTargets.set(new Set(content.connectorIds.filter((id) => available.has(id))));
    this.title.set(content.title ?? '');
    this.description.set(content.description ?? '');
    this.tags.set(content.tags.join(', '));
    this.templateId.set(content.templateId ?? '');
    const sequenceId = content.sequenceId;
    this.sequenceId.set(this.sequenceList().some((s) => s.id === sequenceId) ? sequenceId! : '');
    this.variables.set(Object.entries(content.variables).map(([key, value]) => ({ key, value })));
    // Keep the platform choices only for targets that are still ticked; a connector/destination that
    // has since been removed or disabled would otherwise leave orphaned options on the request.
    this.targetOptions.set(
      Object.fromEntries(
        Object.entries(content.targetOptions ?? {}).filter(([id]) => available.has(id)),
      ),
    );
    this.targetIncludeTags.set(
      Object.fromEntries(
        Object.entries(content.targetIncludeTags ?? {}).filter(([id]) => available.has(id)),
      ),
    );
    // Every entry here is a resolved rating the post was actually created with, so it's re-seeded as
    // an explicit choice (not left "untouched", which would let the connector's current default
    // silently override what this post was really sent with).
    this.targetRating.set(
      Object.fromEntries(
        Object.entries(content.targetRating ?? {}).filter(([id]) => available.has(id)),
      ),
    );
    // The compose form offers one automation rule per target plus reposts from other accounts; a
    // post created some other way (or in an earlier release) with several is re-seeded with just its
    // first rule.
    const automations = Object.entries(content.targetAutomations ?? {}).filter(([id]) =>
      available.has(id),
    );
    this.targetAutomation.set(
      Object.fromEntries(
        automations
          .map(([id, rules]) => [id, rules.find((r) => !r.byConnectorId) ?? null] as const)
          .filter(([, rule]) => rule !== null),
      ),
    );
    this.targetReposters.set(
      Object.fromEntries(
        automations.map(([id, rules]) => [
          id,
          Object.fromEntries(
            rules
              .filter((r) => r.byConnectorId)
              .map((r) => [r.byConnectorId!, Math.round(r.delayHours * 60)]),
          ),
        ]),
      ),
    );
    this.mediaItems.set(
      content.media.map((ref) => ({
        ref,
        name: ref.key.split('/').pop() ?? ref.key,
        alt: ref.alt ?? '',
        mimeType: ref.contentType,
        isDefault: ref.isDefault ?? false,
        framing: ref.framing ?? null,
        focalPoint: ref.focalPoint ?? null,
      })),
    );
    this.ensureDefaultMedia();
    for (const item of this.mediaItems()) this.inspectPrefilledMedia(item);
    if ((this.draftId() || this.replacesPostId()) && content.postAt) {
      this.scheduleEnabled.set(true);
      // <input type="datetime-local"> wants local time with no zone/seconds.
      const local = new Date(content.postAt);
      local.setMinutes(local.getMinutes() - local.getTimezoneOffset());
      this.postAt.set(local.toISOString().slice(0, 16));
    }
    // Otherwise ("post again") deliberately not carrying the old schedule time across: it's
    // almost certainly in the past.
  }

  /** Comma-joined display names, for capability warnings. */
  names(targets: { displayName: string }[]): string {
    return targets.map((t) => t.displayName).join(', ');
  }

  isSelected(id: string): boolean {
    return this.selectedTargets().has(id);
  }

  // ----- per-submission platform options -------------------------------------
  targetOption(connectorId: string, key: string): string {
    return this.targetOptions()[connectorId]?.[key] ?? '';
  }

  targetOptionError(connectorId: string, key: string): string | undefined {
    return this.targetOptionErrors()[`${connectorId}::${key}`];
  }

  patchTargetOption(connectorId: string, key: string, value: string): void {
    this.targetOptions.update((all) => ({
      ...all,
      [connectorId]: { ...all[connectorId], [key]: value },
    }));
  }

  toggleTarget(id: string): void {
    this.selectedTargets.update((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // ----- variables ----------------------------------------------------------
  addVariable(): void {
    this.variables.update((v) => [...v, { key: '', value: '' }]);
  }

  patchVariable(i: number, field: keyof Variable, value: string): void {
    this.variables.update((v) => v.map((x, idx) => (idx === i ? { ...x, [field]: value } : x)));
  }

  removeVariable(i: number): void {
    this.variables.update((v) => v.filter((_, idx) => idx !== i));
  }

  // ----- media --------------------------------------------------------------
  onFilesSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    for (const file of files) this.queueUpload(file);
  }

  /** Starts one file on its way: tray entry first, then pre-flight check, then the upload itself. */
  private queueUpload(file: File): void {
    const task: UploadTask = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      file,
      name: file.name,
      size: file.size,
      progress: 0,
      status: 'checking',
    };
    this.uploadTasks.update((tasks) => [...tasks, task]);
    this.startUpload(task);
  }

  /**
   * The gateway's own hard cap (see {@link MediaLimits}): checked purely locally, against a value
   * already fetched at form load, so an oversized file is rejected instantly — no request at all —
   * instead of only failing partway through (or after) the upload itself.
   */
  private startUpload(task: UploadTask): void {
    const cap = this.mediaLimits()?.maxUploadSizeBytes;
    if (cap != null && task.file.size > cap) {
      this.patchUploadTask(task.id, {
        status: 'error',
        error: translate('compose.fileExceedsLimit', { limit: this.humanFileSize(cap) }),
      });
      return;
    }
    this.runPreflightThenUpload(task);
  }

  /**
   * Checks the file against every enabled connector's size AND dimension caps before uploading it.
   * A small, high-resolution image can sail under a platform's byte cap yet still exceed its max
   * width/height and get silently resized at delivery, so the file's pixel dimensions (decoded
   * locally, never uploaded) are read first for image files. This is still a small, fast request —
   * no bytes are sent to the server beyond the decoded numbers — so it surfaces resize warnings well
   * ahead of the (potentially slow) upload itself, instead of after it.
   */
  private runPreflightThenUpload(task: UploadTask): void {
    const connectorIds = this.enabledConnectors().map((c) => c.id);
    if (connectorIds.length === 0) {
      this.beginTransfer(task, []);
      return;
    }

    this.imageDimensions$(task.file, task.file.type)
      .pipe(
        switchMap((dimensions) => {
          this.patchUploadTask(task.id, { dimensions });
          return this.connectors.checkMedia({
            connectorIds,
            fileSize: task.file.size,
            mimeType: task.file.type,
            width: dimensions?.width ?? null,
            height: dimensions?.height ?? null,
          });
        }),
      )
      .subscribe({
        next: (checks) => {
          this.recordLimits(checks);
          this.beginTransfer(task, checks);
        },
        // Best-effort: a failed pre-flight check shouldn't block the upload itself.
        error: () => this.beginTransfer(task, []),
      });
  }

  /**
   * Decodes an image file's pixel dimensions client-side (the bytes never leave the browser for
   * this) so the pre-flight check can catch a platform's dimension cap, not just its byte-size cap.
   * Resolves to `null` for a non-image file, or one that fails to decode (corrupt file, unsupported
   * format) — the byte-size check still runs either way.
   */
  private imageDimensions$(
    file: Blob,
    mimeType: string,
  ): Observable<{ width: number; height: number } | null> {
    if (!mimeType.startsWith('image/')) return of(null);
    return from(
      createImageBitmap(file)
        .then((bitmap) => {
          const dimensions = { width: bitmap.width, height: bitmap.height };
          bitmap.close();
          return dimensions;
        })
        .catch(() => null),
    );
  }

  private recordLimits(checks: MediaCheckResultItem[]): void {
    this.mediaLimitsByConnector.update((all) => {
      const next = { ...all };
      for (const c of checks) next[c.connectorId] = c;
      return next;
    });
  }

  /**
   * Gives media on a reopened post what a fresh upload gets from its pre-flight: dimensions and the
   * platform limits to judge them against, so the pad/crop choice is offered here too. Best-effort,
   * like the pre-flight itself.
   */
  private inspectPrefilledMedia(item: MediaItem): void {
    const key = item.ref.key;
    const mimeType = item.ref.contentType;
    if (item.framing?.crop) this.loadPreview(item);
    this.media
      .info(item.ref)
      .pipe(
        switchMap((info) => {
          if (info.width && info.height)
            return of({ size: info.size, width: info.width, height: info.height });
          if (!mimeType.startsWith('image/')) return of({ size: info.size });
          // A format the server can't measure: decode it here, as the upload did.
          return this.media.content(item.ref).pipe(
            switchMap((blob) => this.imageDimensions$(blob, mimeType)),
            map((dimensions) => ({ size: info.size, ...dimensions })),
          );
        }),
        switchMap((info: { size: number; width?: number; height?: number }) => {
          this.patchMediaByKey(key, {
            fileSize: info.size,
            width: info.width,
            height: info.height,
          });
          const connectorIds = this.enabledConnectors().map((c) => c.id);
          if (connectorIds.length === 0) return of([]);
          return this.connectors.checkMedia({
            connectorIds,
            fileSize: info.size,
            mimeType,
            width: info.width ?? null,
            height: info.height ?? null,
          });
        }),
      )
      .subscribe({
        next: (checks) => {
          this.recordLimits(checks);
          this.patchMediaByKey(key, { resizeChecks: checks });
        },
        error: () => undefined,
      });
  }

  /** Fetches a prefilled image for the crop and focal point editors, unless it's already here. */
  private loadPreview(item: MediaItem | undefined): void {
    if (!item || item.previewUrl || item.previewState === 'loading') return;
    const key = item.ref.key;
    this.patchMediaByKey(key, { previewState: 'loading' });
    this.media.content(item.ref).subscribe({
      next: (blob) => {
        // Removed (or the page left) while it was downloading: nothing would revoke the URL.
        if (this.destroyed || !this.mediaItems().some((m) => m.ref.key === key)) return;
        this.patchMediaByKey(key, {
          previewUrl: URL.createObjectURL(blob),
          previewState: undefined,
        });
      },
      error: () => this.patchMediaByKey(key, { previewState: 'failed' }),
    });
  }

  private beginTransfer(task: UploadTask, resizeChecks: MediaCheckResultItem[]): void {
    this.patchUploadTask(task.id, { status: 'uploading' });
    this.media.upload(task.file).subscribe({
      next: (event) => {
        if (event.type === HttpEventType.UploadProgress && event.total) {
          this.patchUploadTask(task.id, {
            progress: Math.round((100 * event.loaded) / event.total),
          });
        } else if (event.type === HttpEventType.Response && event.body) {
          this.completeUpload(task, event.body, resizeChecks);
        }
      },
      error: (err: HttpErrorResponse) => {
        this.patchUploadTask(task.id, { status: 'error', error: this.uploadErrorMessage(err) });
      },
    });
  }

  private completeUpload(
    task: UploadTask,
    ref: MediaRef,
    resizeChecks: MediaCheckResultItem[],
  ): void {
    const dimensions = this.uploadTasks().find((t) => t.id === task.id)?.dimensions;
    const item: MediaItem = {
      ref,
      name: task.name,
      alt: '',
      fileSize: task.size,
      mimeType: task.file.type,
      resizeChecks,
      // The very first image attached becomes the default; later ones don't disturb an existing
      // choice. ensureDefaultMedia() below covers the empty-list race between concurrent uploads.
      isDefault: this.mediaItems().length === 0,
      width: dimensions?.width,
      height: dimensions?.height,
      previewUrl: dimensions ? URL.createObjectURL(task.file) : undefined,
      framing: null,
    };
    this.mediaItems.update((m) => [...m, item]);
    this.ensureDefaultMedia();
    this.uploadTasks.update((tasks) => tasks.filter((t) => t.id !== task.id));
  }

  private patchUploadTask(id: string, patch: Partial<UploadTask>): void {
    this.uploadTasks.update((tasks) => tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  }

  private uploadErrorMessage(err: HttpErrorResponse): string {
    if (err.status === 413) return translate('compose.fileTooLarge');
    if (err.status === 0) return translate('compose.networkError');
    return (err.error as { error?: string } | null)?.error || translate('compose.uploadFailed');
  }

  /** Drops a failed upload from the tray without retrying it. */
  dismissUploadTask(id: string): void {
    this.uploadTasks.update((tasks) => tasks.filter((t) => t.id !== id));
  }

  /** Re-attempts a failed upload from scratch, using the same file. */
  retryUpload(id: string): void {
    const task = this.uploadTasks().find((t) => t.id === id);
    if (!task) return;
    this.patchUploadTask(id, { status: 'checking', progress: 0, error: undefined });
    this.startUpload(task);
  }

  /** e.g. 4.2 MB — for the upload tray, where a raw byte count isn't very readable. */
  humanFileSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    const units = ['KB', 'MB', 'GB'];
    let value = bytes / 1024;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
      value /= 1024;
      unit++;
    }
    return `${value.toFixed(1)} ${units[unit]}`;
  }

  /** The attachment cap reported for a target's connector, if known (see {@link mediaLimitsByConnector}). */
  maxAttachmentsFor(target: SelectableTarget): number | null {
    return this.mediaLimitsByConnector()[target.connectorId]?.maxMediaAttachments ?? null;
  }

  /** Returns the names of selected connectors that will resize the given media item. */
  resizeLabelsFor(item: MediaItem): string {
    if (!item.resizeChecks?.length) return '';
    const selectedConnectorIds = new Set(this.selectedConnectors().map((t) => t.connectorId));
    return item.resizeChecks
      .filter((c) => c.willResize && selectedConnectorIds.has(c.connectorId))
      .map((c) => c.displayName)
      .join(', ');
  }

  patchAlt(i: number, value: string): void {
    this.mediaItems.update((m) => m.map((x, idx) => (idx === i ? { ...x, alt: value } : x)));
  }

  /**
   * Marks one attached image as the "default": the one single-image platforms (FurAffinity) use
   * when several are attached, instead of rejecting the post.
   */
  setDefaultMedia(i: number): void {
    this.mediaItems.update((m) => m.map((x, idx) => ({ ...x, isDefault: idx === i })));
  }

  removeMedia(i: number): void {
    const url = this.mediaItems()[i]?.previewUrl;
    if (url) URL.revokeObjectURL(url);
    this.mediaItems.update((m) => m.filter((_, idx) => idx !== i));
    this.ensureDefaultMedia();
  }

  // ----- framing (issue #39) ------------------------------------------------
  /** Opens or closes the optional framing controls for an image no selected target requires it for. */
  toggleFraming(i: number): void {
    this.patchMedia(i, { framingOpen: !this.mediaItems()[i]?.framingOpen });
  }

  /**
   * Switches an image between padding and cropping, keeping any shape already chosen. A first choice on
   * a later carousel image starts at the first one's shape, so Instagram has nothing left to crop.
   */
  setFramingMode(i: number, mode: MediaFramingMode): void {
    const item = this.mediaItems()[i];
    if (!item) return;
    const aspectRatio = item.framing ? item.framing.aspectRatio : this.firstShape(i);
    this.applyFraming(i, mode, aspectRatio ?? null);
  }

  /** Sets the shape to pad or crop to; null frees it. Restarts a crop at the largest such region. */
  setFramingShape(i: number, aspectRatio: number | null): void {
    const framing = this.mediaItems()[i]?.framing;
    if (framing) this.applyFraming(i, framing.mode, aspectRatio);
  }

  private applyFraming(i: number, mode: MediaFramingMode, aspectRatio: number | null): void {
    const item = this.mediaItems()[i];
    if (mode === MediaFramingMode.Pad) {
      const background = item.framing?.background ?? null;
      this.patchMedia(i, { framing: { mode, background, aspectRatio } });
      return;
    }
    this.loadPreview(item);
    const range = this.cropRangeFor(i, aspectRatio);
    const crop = item.width && item.height ? initialCrop(item.width, item.height, range) : null;
    this.patchMedia(i, { framing: { mode, crop, aspectRatio } });
  }

  /** What a crop must stay inside: the chosen shape, else whatever the selected platforms accept. */
  cropRangeFor(i: number, aspectRatio: number | null | undefined): AspectRange {
    return aspectRatio
      ? { min: aspectRatio, max: aspectRatio }
      : (this.framingInfo()[i]?.cropRange ?? OPEN_RANGE);
  }

  /** The first carousel image's shape, for the images after it. */
  private firstShape(i: number): number | null {
    return i > 0 ? (this.carouselShapes()?.[0] ?? null) : null;
  }

  /** Shapes on offer for an image: the first image's, the presets the platforms accept, and the current one. */
  shapeOptions(i: number): { ratio: number; label: string }[] {
    const first = this.firstShape(i);
    const range = this.framingInfo()[i]?.cropRange ?? OPEN_RANGE;
    const options = SHAPE_PRESETS.filter(
      ({ ratio }) => ratio !== first && ratio >= range.min && ratio <= range.max,
    );
    if (first !== null) options.unshift({ ratio: first, label: 'compose.shapeFirst' });
    const current = this.mediaItems()[i]?.framing?.aspectRatio;
    if (current && !options.some(({ ratio }) => ratio === current))
      options.push({ ratio: current, label: 'compose.shapeCustom' });
    return options;
  }

  /** Sets the padding colour ("#rrggbb"), or null for transparent. */
  setPadBackground(i: number, background: string | null): void {
    const aspectRatio = this.mediaItems()[i]?.framing?.aspectRatio ?? null;
    this.patchMedia(i, { framing: { mode: MediaFramingMode.Pad, background, aspectRatio } });
  }

  setCrop(i: number, crop: CropRegion): void {
    const aspectRatio = this.mediaItems()[i]?.framing?.aspectRatio ?? null;
    this.patchMedia(i, { framing: { mode: MediaFramingMode.Crop, crop, aspectRatio } });
  }

  clearFraming(i: number): void {
    this.patchMedia(i, { framing: null, framingOpen: false });
  }

  // ----- focal point ---------------------------------------------------------
  isImage(item: MediaItem): boolean {
    return item.ref.contentType.startsWith('image/');
  }

  toggleFocal(i: number): void {
    const item = this.mediaItems()[i];
    if (!item) return;
    if (!item.focalOpen) this.loadPreview(item);
    this.patchMedia(i, { focalOpen: !item.focalOpen });
  }

  setFocalPoint(i: number, focalPoint: FocalPoint | null): void {
    this.patchMedia(i, { focalPoint });
  }

  private patchMediaByKey(key: string, patch: Partial<MediaItem>): void {
    this.mediaItems.update((m) => m.map((x) => (x.ref.key === key ? { ...x, ...patch } : x)));
  }

  private patchMedia(i: number, patch: Partial<MediaItem>): void {
    this.mediaItems.update((m) => m.map((x, idx) => (idx === i ? { ...x, ...patch } : x)));
  }

  /** Guarantees exactly one item is flagged default whenever media is attached. */
  private ensureDefaultMedia(): void {
    this.mediaItems.update((m) =>
      m.length > 0 && !m.some((x) => x.isDefault)
        ? m.map((x, idx) => (idx === 0 ? { ...x, isDefault: true } : x))
        : m,
    );
  }

  // ----- submit -------------------------------------------------------------
  /** Assembles the request body from current form state. Shared by submit and saveDraft. */
  private buildBody(): CreatePostRequest {
    const tags = this.tags()
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const vars = this.variables().filter((v) => v.key.trim());
    const variables = vars.length
      ? Object.fromEntries(vars.map((v) => [v.key.trim(), v.value]))
      : null;

    const media: MediaRef[] = this.mediaItems().map((m) => ({
      ...m.ref,
      alt: m.alt.trim() || null,
      isDefault: m.isDefault,
      framing: m.framing ?? null,
      focalPoint: m.focalPoint ?? null,
    }));

    let postAt: string | null = null;
    if (this.scheduleEnabled() && this.postAt()) {
      postAt = new Date(this.postAt()).toISOString();
    }

    // Only send choices for targets actually being posted to, and drop blanks: an unset field means
    // "use the platform's default", which the server represents by the key being absent.
    const targetOptions: Record<string, Record<string, string>> = {};
    for (const group of this.targetOptionGroups()) {
      const chosen = Object.fromEntries(
        group.fields
          .map((f) => [f.key, this.targetOption(group.target.selectionId, f.key).trim()] as const)
          .filter(([, value]) => value.length > 0),
      );
      if (Object.keys(chosen).length) targetOptions[group.target.selectionId] = chosen;
    }

    // Only send a per-target choice that differs from the connector's own default — an absent
    // entry already falls back to that default server-side, and RequiresTags platforms ignore
    // this regardless.
    const targetIncludeTags: Record<string, boolean> = {};
    for (const target of this.selectedConnectors()) {
      const chosen = this.includeTagsFor(target);
      if (chosen !== target.defaultIncludeTags) targetIncludeTags[target.selectionId] = chosen;
    }

    // Unlike targetIncludeTags, the server applies no fallback of its own for rating (it's a
    // per-target value now, not one shared field): send whatever's actually showing for each rated
    // target, default-resolved or overridden, and omit only where nothing is chosen at all.
    const targetRating: Record<string, ContentRating> = {};
    for (const row of this.ratingByTarget()) {
      if (row.rating != null) targetRating[row.target.selectionId] = row.rating;
    }

    const targetAutomations: Record<string, AutomationRequest[]> = {};
    for (const row of this.automationByTarget()) {
      const rules: AutomationRequest[] = row.rule != null ? [row.rule] : [];
      for (const r of row.reposters) {
        if (r.minutes != null)
          rules.push({
            action: AutomationAction.Repost,
            delayHours: r.minutes / 60,
            byConnectorId: r.connector.id,
          });
      }
      if (rules.length) targetAutomations[row.target.selectionId] = rules;
    }

    return {
      targets: [...this.selectedTargets()],
      title: this.title().trim() || null,
      description: this.description().trim() || null,
      htmlDescription: null,
      tags: tags.length ? tags : null,
      media: media.length ? media : null,
      templateId: this.templateId() || null,
      variables,
      postAt,
      sequenceId: this.sequenceId() || null,
      targetOptions: Object.keys(targetOptions).length ? targetOptions : null,
      targetIncludeTags: Object.keys(targetIncludeTags).length ? targetIncludeTags : null,
      targetRating: Object.keys(targetRating).length ? targetRating : null,
      targetAutomations: Object.keys(targetAutomations).length ? targetAutomations : null,
    };
  }

  submit(): void {
    const targets = [...this.selectedTargets()];
    if (targets.length === 0) {
      this.toast.warning(translate('compose.pickLeastOneTarget'));
      return;
    }
    if (this.furAffinityIssues().length) {
      this.toast.warning(translate('compose.completeFuraffinityRequirements'));
      return;
    }
    if (this.artconomyIssues().length) {
      this.toast.warning(translate('compose.completeArtconomyRequirements'));
      return;
    }
    if (this.deviantArtIssues().length) {
      this.toast.warning(translate('compose.completeDeviantArtRequirements'));
      return;
    }
    if (this.videoUnsupportedTargets().length) {
      this.toast.warning(
        translate('compose.videoUnsupported', {
          platforms: this.names(this.videoUnsupportedTargets()),
        }),
      );
      return;
    }
    if (this.tagsRequiredIssues().length) {
      this.toast.warning(
        translate('compose.addTags'),
        translate('compose.required2', { platforms: this.tagsRequiredIssues().join(', ') }),
      );
      return;
    }
    if (this.mediaRequiredIssues().length) {
      this.toast.warning(
        translate('compose.attachMedia'),
        translate('compose.required2', { platforms: this.mediaRequiredIssues().join(', ') }),
      );
      return;
    }
    if (this.ratingRequiredIssues().length) {
      this.toast.warning(
        translate('compose.chooseContentRating'),
        translate('compose.required2', { platforms: this.ratingRequiredIssues().join(', ') }),
      );
      return;
    }
    if (Object.keys(this.targetOptionErrors()).length) {
      this.toast.warning(translate('compose.fixPlatformOptions'));
      return;
    }
    if (this.automationDelayIssues().length) {
      this.toast.warning(
        translate('compose.setAutomationDelay'),
        translate('compose.needsDelayGreaterThan', {
          platforms: this.automationDelayIssues().join(', '),
        }),
      );
      return;
    }

    const body = this.buildBody();
    const draftId = this.draftId();
    const replacesPostId = this.replacesPostId();

    this.submitting.set(true);
    if (replacesPostId) {
      this.posts.replace(replacesPostId, body).subscribe({
        next: (res) => {
          this.toast.success(translate('compose.postUpdated'));
          this.router.navigate(['/posts', res.postId]);
        },
        error: (err) => {
          this.toast.error(translate('compose.couldNotUpdatePost'), err?.error?.error);
          this.submitting.set(false);
        },
      });
      return;
    }
    if (draftId) {
      // Editing an existing draft: persist the edits, then publish it. It stops being a draft.
      this.posts.updateDraft(draftId, body).subscribe({
        next: () =>
          this.posts.publish(draftId).subscribe({
            next: () => {
              this.toast.success(
                body.postAt ? translate('compose.postScheduled') : translate('compose.postQueued'),
              );
              this.router.navigate(['/posts', draftId]);
            },
            error: (err) => {
              this.toast.error(translate('compose.couldNotPublishDraft'), err?.error?.error);
              this.submitting.set(false);
            },
          }),
        error: (err) => {
          this.toast.error(translate('compose.couldNotSaveDraft'), err?.error?.error);
          this.submitting.set(false);
        },
      });
      return;
    }

    this.posts.create(body).subscribe({
      next: (res) => {
        this.toast.success(
          body.postAt ? translate('compose.postScheduled') : translate('compose.postQueued'),
        );
        this.router.navigate(['/posts', res.postId]);
      },
      error: (err) => {
        this.toast.error(translate('compose.couldNotCreatePost'), err?.error?.error);
        this.submitting.set(false);
      },
    });
  }

  /**
   * Saves the current form state as a draft: deliberately skips the submit-time validation
   * (rating/FurAffinity/target-option checks), since the whole point is to save something
   * incomplete for later. Creates a new draft the first time, then updates that same post on
   * every subsequent save.
   */
  saveDraft(): void {
    const body: CreatePostRequest = { ...this.buildBody(), isDraft: true };
    const draftId = this.draftId();

    this.savingDraft.set(true);
    const done = () => {
      this.toast.success(translate('compose.draftSaved'));
      this.savingDraft.set(false);
    };
    const fail = (err: unknown) => {
      this.toast.error(
        translate('compose.couldNotSaveDraft'),
        (err as { error?: { error?: string } })?.error?.error,
      );
      this.savingDraft.set(false);
    };

    if (draftId) {
      this.posts.updateDraft(draftId, body).subscribe({ next: done, error: fail });
    } else {
      this.posts.create(body).subscribe({
        next: (res) => {
          this.draftId.set(res.postId);
          done();
        },
        error: fail,
      });
    }
  }
}
