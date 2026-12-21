/**
 * TypeScript mirrors of the PostyFox core-api / post-api DTOs.
 *
 * The APIs serialise with `JsonSerializerDefaults.Web` (camelCase property names,
 * enums as **numbers**), so enum members below carry their integer values.
 */

// ---------------------------------------------------------------------------
// Enums (numeric: must match PostyFox.Domain.Enums)
// ---------------------------------------------------------------------------

/** Status of a single per-platform delivery target. */
export enum TargetStatus {
  Queued = 0,
  Generating = 1,
  Ready = 2,
  Delivering = 3,
  Delivered = 4,
  Failed = 5,
  Cancelled = 6,
}

/** Aggregated status of a root post across all its targets. */
export enum PostRootStatus {
  Queued = 0,
  Generating = 1,
  Delivering = 2,
  Delivered = 3,
  PartiallyFailed = 4,
  Failed = 5,
  Cancelled = 6,
  /** Saved but not yet submitted; has no targets/queue activity until published. */
  Draft = 7,
}

/** How a connector's stored credential was last set (mirrors core's `CredentialSource`). */
export enum CredentialSource {
  /** Entered in the connector's secure fields. */
  Manual = 0,
  /** Written by an OAuth connect flow. */
  OAuth = 1,
}

/** Author-selected audience/content classification for platforms that require it. */
export enum ContentRating {
  General = 0,
  Mature = 1,
  Adult = 2,
  Extreme = 3,
}

/** A post-delivery action a target automation rule can take (issue #323). */
export enum AutomationAction {
  /** Repost/reblog/boost the delivered target on its own platform. */
  Repost = 0,
  /** Delete the delivered target from its platform. */
  Delete = 1,
}

/** Lifecycle of a single target automation rule. */
export enum AutomationStatus {
  /** Not yet run: either still waiting for its target to deliver, or waiting for its due time. */
  Pending = 0,
  /** Ran successfully. */
  Done = 1,
  /** Ran and failed (see {@link PostTargetAutomation.error}). */
  Failed = 2,
  /** Cancelled by the user, or by its target being cancelled, before it ran. */
  Cancelled = 3,
}

/** Lifecycle of an account-delegation invite (issue #409). */
export enum InviteStatus {
  Pending = 0,
  Accepted = 1,
  Revoked = 2,
}

// ---------------------------------------------------------------------------
// Profile / API keys
// ---------------------------------------------------------------------------

export interface UserSettings {
  includeAdvertisingLine: boolean;
  /** Opt-in (issue #420): show the user's Gravatar, proxied through `/api/profile/avatar`. */
  useGravatar: boolean;
}

export interface ApiKey {
  id: string;
  prefix: string;
  name: string | null;
  createdAt: string;
  revokedAt: string | null;
}

/** Returned once at creation; the plaintext `apiKey` is never retrievable again. */
export interface ApiKeyCreated {
  id: string;
  apiKey: string;
  prefix: string;
}

export interface CreateKeyRequest {
  name?: string | null;
}

// ---------------------------------------------------------------------------
// Account delegation (issue #409: invite other users to manage your account)
// ---------------------------------------------------------------------------

/** An invite the current user sent, or one addressed to them awaiting acceptance. */
export interface AccountInvite {
  id: string;
  ownerEmail: string;
  inviteeEmail: string;
  status: InviteStatus;
  createdAt: string;
  expiresAt: string;
  acceptedAt: string | null;
  isExpired: boolean;
}

/** An account the current user can act as: themselves, or an owner who's granted them access. */
export interface AccountAccess {
  userId: string;
  email: string | null;
  isSelf: boolean;
}

/** A member with delegated access to the current user's (owner's) account. */
export interface AccountMember {
  memberUserId: string;
  memberEmail: string;
  createdAt: string;
}

export interface CreateInviteRequest {
  email: string;
}

export interface AcceptInviteRequest {
  token: string;
}

export interface AdminAccess {
  isAdmin: boolean;
}

export interface OperationalSecret {
  key: string;
  component: string;
  displayName: string;
  description: string;
  configured: boolean;
}

export interface PairedUserAgentSetting {
  platform: string;
  name: string;
  usePairedUserAgent: boolean;
}

/** One published terms of service version (issue #417). */
export interface TermsOfService {
  version: number;
  /** Markdown. */
  content: string;
  publishedAt: string;
}

export interface TermsStatus {
  /** null when no terms are in force. */
  current: TermsOfService | null;
  accepted: boolean;
  /** Acceptance by the account being acted as; equals `accepted` when acting as yourself. */
  ownerAccepted: boolean;
}

// ---------------------------------------------------------------------------
// Services catalogue + connectors
// ---------------------------------------------------------------------------

/** A risk to show the user before they connect a platform; the link is shown only when both `href` and `linkText` are set. */
export interface ConnectorWarning {
  text: string;
  href: string | null;
  linkText: string | null;
}

/** Capabilities a platform supports (surfaced by the connector's Describe() in core). */
export interface Capabilities {
  supportsTitle: boolean;
  supportsMedia: boolean;
  /** True when a delivery to this platform must include at least one media attachment (Instagram: no text-only posts). */
  requiresMedia: boolean;
  /** True when a post with no media is delivered as text-only (FurAffinity journals), exempt from required tags and rating. */
  supportsTextOnly: boolean;
  /** Risk to show before connecting (e.g. the site's terms may not allow automated posting), or null. */
  warning: ConnectorWarning | null;
  supportsThreads: boolean;
  /** Max characters the platform accepts, or null for effectively unlimited. */
  maxContentLength: number | null;
  /** True when the platform offers an interactive OAuth "connect" flow instead of pasted secrets. */
  supportsOAuth: boolean;
  /** True when authentication is supplied by a PostyFox Connect browser client. */
  supportsCookiePairing: boolean;
  /** True when the platform can represent an authored content rating. */
  supportsRating: boolean;
  /** True when each delivery must include an explicit content rating. */
  requiresRating: boolean;
  /** True when the platform has a native tags field it sends tags through directly. */
  supportsTags: boolean;
  /** True when a delivery to this platform must include at least one tag. */
  requiresTags: boolean;
  /**
   * The fewest distinct tags a delivery needs when {@link requiresTags} applies (Artconomy: 5); 0
   * when tags aren't required. Waived along with {@link requiresTags} for a text-only post.
   */
  minTags: number;
  /**
   * True when a single login can post to several distinct chats/channels (e.g. Telegram). The
   * connector itself is not a selectable target for these platforms: the compose form offers each
   * exposed {@link ConnectorDestinationSummary} instead. See connectors.component for how the user
   * picks which of the platform's live targets to expose.
   */
  supportsMultipleTargets: boolean;
  /**
   * True when the platform supports a click-to-reveal content warning (Fediverse's "CW"). The actual
   * per-submission text (when the author opts in) travels as a {@link ServiceDefinition.postOptionsSchema}
   * field, same as FurAffinity's category/species/gender. Never inferred from the post title.
   */
  supportsContentWarning: boolean;
  /** True when the platform can repost/reblog/boost an already-delivered post. */
  supportsRepost: boolean;
  /** True when the platform can delete an already-delivered post. */
  supportsDelete: boolean;
  /** Hours after delivery that comments are read back; null or absent when they aren't. */
  commentWatchHours?: number | null;
  /**
   * Connectors whose platforms share a network (every Fediverse platform shares one) can repost each
   * other's posts from another account. Null or absent when only the posting account can repost.
   */
  repostNetwork?: string | null;
  /**
   * False when the platform can repost another account's post only on its own platform (Studiofed boosts
   * only posts its server holds), so it is offered as a reposter only for targets on that platform.
   * Absent from older servers: treat as true.
   */
  repostsByUrl?: boolean;
}

export interface ServiceDefinition extends Capabilities {
  id: string;
  name: string;
  enabled: boolean;
  /** Flat JSON object of non-secret config fields, e.g. `{"Webhook":""}`. */
  configSchema: string;
  /** Flat JSON object of secret config fields, or null. */
  secureConfigSchema: string | null;
  /**
   * Field descriptors for choices the platform takes *per submission* rather than per account:
   * FurAffinity's category, species, gender and gallery folders. Same format as
   * {@link configSchema}; null when the platform has none. Rendered by the compose form once per
   * selected target and submitted as {@link CreatePostRequest.targetOptions}.
   */
  postOptionsSchema: string | null;
  platform: string;
}

export interface UserConnector {
  id: string;
  serviceDefinitionId: string;
  platform: string;
  displayName: string;
  /** JSON string of the stored non-secret config. */
  configJson: string;
  enabled: boolean;
  /**
   * This connector's default "include tags" value for a new post target. Pre-fills the compose
   * form's per-target toggle unless the author overrides it for that post.
   */
  defaultIncludeTags: boolean;
  /**
   * This connector's default content rating for a new post target, on platforms that can represent
   * one (see {@link ServiceDefinition.supportsRating}). Pre-fills the compose form's per-target
   * rating picker unless the author overrides it for that post. Null when no default is configured.
   */
  defaultRating: ContentRating | null;
  /**
   * How the stored credential was last set; null when unknown (none yet, or stored before this was
   * tracked). Lets platforms offering both OAuth and manual secrets show the right one.
   */
  credentialSource: CredentialSource | null;
}

export interface UserConnectorUpsertRequest {
  id?: string | null;
  serviceDefinitionId: string;
  displayName: string;
  configJson: string;
  /** Written to the secret store; omit to leave unchanged. */
  secureConfigJson?: string | null;
  enabled: boolean;
  /** See {@link UserConnector.defaultIncludeTags}. */
  defaultIncludeTags: boolean;
  /** See {@link UserConnector.defaultRating}. */
  defaultRating: ContentRating | null;
}

export interface AuthState {
  isAuthenticated: boolean;
  detail?: string | null;
}

export interface ConnectorCookiePairingStart {
  pairingToken: string;
  expiresAt: string;
}

export interface ConnectorTarget {
  id: string;
  name: string;
}

/**
 * One destination (chat/channel) a user has exposed for posting under a connector. See
 * `GET/PUT /api/connectors/{id}/destinations`. Only meaningful for connectors whose
 * {@link ServiceDefinition.supportsMultipleTargets} is true.
 */
export interface ConnectorDestination {
  id: string;
  connectorId: string;
  externalId: string;
  name: string;
}

/**
 * A {@link ConnectorDestination} flattened with its owning connector's identity, as returned by
 * `GET /api/connectors/destinations`: everything the compose form needs to build its full set of
 * selectable delivery targets.
 */
export interface ConnectorDestinationSummary {
  id: string;
  connectorId: string;
  platform: string;
  connectorDisplayName: string;
  externalId: string;
  name: string;
}

export interface ConnectorDestinationInput {
  externalId: string;
  name: string;
}

export interface SetConnectorDestinationsRequest {
  destinations: ConnectorDestinationInput[];
}

export interface TelegramLoginStep {
  /** e.g. 'code', 'password', 'complete'. */
  status: string;
  /** The kind of value the server is asking for next. */
  input?: string | null;
  /** Human-readable prompt for the requested value. */
  label?: string | null;
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

export interface Template {
  id: string;
  title: string;
  markdownBody: string;
}

export interface TemplateUpsertRequest {
  id?: string | null;
  title: string;
  markdownBody: string;
}

// ---------------------------------------------------------------------------
// Tag presets
// ---------------------------------------------------------------------------

export interface TagPreset {
  id: string;
  name: string;
  tags: string[];
}

export interface TagPresetUpsertRequest {
  id?: string | null;
  name: string;
  tags: string[];
}

// ---------------------------------------------------------------------------
// Text templates
// ---------------------------------------------------------------------------

/**
 * A reusable, named text snippet referenced inline in a post's title/description as `{{tt:name}}`
 * and resolved per delivery target: the entry in {@link connectorValues} for that target's connector,
 * falling back to {@link defaultValue}, falling back to an empty string.
 */
export interface TextTemplate {
  id: string;
  name: string;
  defaultValue: string;
  /** Per-connector override values, keyed by {@link UserConnector.id}. */
  connectorValues: Record<string, string>;
}

export interface TextTemplateUpsertRequest {
  id?: string | null;
  name: string;
  defaultValue: string;
  connectorValues: Record<string, string>;
}

// ---------------------------------------------------------------------------
// Media
// ---------------------------------------------------------------------------

/**
 * Global upload limits from `GET /api/media/limits`. Mirrors the gateway's own configured cap
 * (kept in sync by the deployment, not introspected) so the frontend can reject an oversized file
 * before attempting the upload, instead of only discovering it from a failed request.
 */
export interface MediaLimits {
  /** Max upload size in bytes the gateway accepts for POST /api/media; null = not configured. */
  maxUploadSizeBytes: number | null;
}

export interface MediaRef {
  container: string;
  key: string;
  contentType: string;
  alt?: string | null;
  /**
   * Author-chosen "primary" image among several attachments. Platforms limited to a single image
   * (FurAffinity) submit this one instead of rejecting a multi-image post; platforms that accept
   * multiple images ignore it and attach everything.
   */
  isDefault?: boolean;
  /**
   * How to fit this image into a platform's accepted aspect-ratio range (issue #39). Applied only on
   * platforms whose range the image falls outside, and on Instagram, which recrops carousel images
   * itself; null/absent means no choice was made.
   */
  framing?: MediaFraming | null;
  /** Spot that platforms cropping their own previews (Fediverse) should keep in view. */
  focalPoint?: FocalPoint | null;
}

/** A point on the upright image as fractions (0..1), origin top-left. */
export interface FocalPoint {
  x: number;
  y: number;
}

/** An uploaded file's size, and its upright pixel dimensions when it's an image the server can read. */
export interface MediaInfo {
  size: number;
  width: number | null;
  height: number | null;
}

/** How an image outside a platform's accepted aspect-ratio range is brought within it. */
export enum MediaFramingMode {
  /** Extend the short sides with {@link MediaFraming.background}. */
  Pad = 0,
  /** Cut the image down to {@link MediaFraming.crop}. */
  Crop = 1,
}

/** A crop rectangle as fractions (0..1) of the upright image, origin top-left. */
export interface CropRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MediaFraming {
  mode: MediaFramingMode;
  /** "#rrggbb" padding colour, or null for transparent (white where the format has no alpha). */
  background?: string | null;
  crop?: CropRegion | null;
  /** Chosen width ÷ height; null leaves a crop free and pads only as far as a platform needs. */
  aspectRatio?: number | null;
}

/** Live per-connector limits reported by `GET /api/connectors/{id}/limits`. */
export interface ConnectorLimits {
  maxContentLength: number | null;
  maxMediaAttachments: number | null;
  supportedMimeTypes: string[] | null;
  /** Max image file size in bytes; null = no reported cap. */
  imageSizeLimit: number | null;
  /** Max video file size in bytes; null = no reported cap. */
  videoSizeLimit: number | null;
  /** Max image pixel dimensions; null = no reported cap. A file within imageSizeLimit can still exceed these and get resized regardless. */
  imageMaxWidth: number | null;
  imageMaxHeight: number | null;
  /** Max video pixel dimensions; null = no reported cap. */
  videoMaxWidth: number | null;
  videoMaxHeight: number | null;
}

/**
 * Request body for `POST /api/connectors/media-check`. `width`/`height` are the file's decoded
 * pixel dimensions (image only) — omit them for a non-image file, or one the client couldn't decode;
 * without them, a small but high-resolution image that trips a platform's dimension cap rather than
 * its byte cap would silently pass this check yet still get resized at delivery.
 */
export interface MediaCheckRequest {
  connectorIds: string[];
  fileSize: number;
  mimeType: string;
  width?: number | null;
  height?: number | null;
}

/**
 * Per-connector result from `POST /api/connectors/media-check`.
 * `willResize` is true when the file exceeds the connector's size OR dimension cap and will be
 * automatically resized/transcoded before delivery. Needs only the file's size/type/dimensions
 * (not its bytes), so it's cheap to call the moment a file is selected, ahead of the upload itself.
 */
export interface MediaCheckResultItem {
  connectorId: string;
  platform: string;
  displayName: string;
  willResize: boolean;
  imageSizeLimit: number | null;
  videoSizeLimit: number | null;
  /** The platform's cap on attachments per post; null means no reported cap. */
  maxMediaAttachments: number | null;
  imageMaxWidth: number | null;
  imageMaxHeight: number | null;
  videoMaxWidth: number | null;
  videoMaxHeight: number | null;
  /** Width ÷ height bounds the platform rejects images outside of; null means no bound. */
  imageMinAspectRatio?: number | null;
  imageMaxAspectRatio?: number | null;
  /** True when the checked image is outside that range and needs padding or cropping. */
  needsFraming?: boolean;
  /** Image and video formats the platform takes; no video format means image-only (issue #40). */
  supportedMimeTypes?: string[] | null;
}

// ---------------------------------------------------------------------------
// Posts
// ---------------------------------------------------------------------------

export interface CreatePostRequest {
  /**
   * Either a {@link UserConnector.id} (single-destination platforms) or a
   * {@link ConnectorDestinationSummary.id} (multi-target platforms like Telegram, one entry per
   * chat/channel the user picked).
   */
  targets: string[];
  title?: string | null;
  description?: string | null;
  htmlDescription?: string | null;
  tags?: string[] | null;
  media?: MediaRef[] | null;
  templateId?: string | null;
  variables?: Record<string, string> | null;
  postAt?: string | null;
  /**
   * Per-submission platform choices, keyed by target connector id (see
   * {@link ServiceDefinition.postOptionsSchema}). Validated server-side; anything the platform does
   * not declare is dropped.
   */
  targetOptions?: Record<string, Record<string, string>> | null;
  /**
   * Per-target "include tags" choice, keyed by the same target id used in {@link targets}. Absent
   * entries default to true. Forced true (ignored) for a target whose platform requires tags.
   * See {@link ServiceDefinition.requiresTags}.
   */
  targetIncludeTags?: Record<string, boolean> | null;
  /**
   * Per-target content rating, keyed by the same target id used in {@link targets}, on platforms
   * that can represent one ({@link ServiceDefinition.supportsRating}). Unlike
   * {@link targetIncludeTags} this is stored exactly as sent: the server does not fall back to the
   * connector's own {@link UserConnector.defaultRating} itself, so the compose form resolves and
   * sends that default itself when the author hasn't overridden it. An absent entry means "no rating
   * for this target".
   */
  targetRating?: Record<string, ContentRating> | null;
  /**
   * Post-delivery automation rules per target (issue #323), keyed by the same target id used in
   * {@link targets}: repost/reblog or delete a delivered target after an author-chosen delay.
   * Rejected if the target's platform doesn't declare the requested action ({@link Capabilities.supportsRepost}/
   * {@link Capabilities.supportsDelete}).
   */
  targetAutomations?: Record<string, AutomationRequest[]> | null;
  /**
   * Save this as a draft instead of submitting it: no targets are resolved/validated and nothing is
   * enqueued for delivery. `targets`/`targetOptions` are still stored as-authored so the draft can be
   * edited and eventually published (`POST /{id}/publish`).
   */
  isDraft?: boolean;
  /** A sequence (issue #36) whose steps are attached as follow-ups once the post is submitted. */
  sequenceId?: string | null;
}

/** What a follow-up step does (issue #36). */
export enum SequenceStepAction {
  Post = 0,
  /** Repost the parent on every target that supports it. */
  Repost = 1,
}

/** Lifecycle of a follow-up attached to a post. */
export enum FollowUpStatus {
  Active = 0,
  Done = 1,
  Failed = 2,
  Cancelled = 3,
}

/** One follow-up step. Delay and repeats count from the parent post's delivery. */
export interface SequenceStep {
  action: SequenceStepAction;
  delayHours: number;
  title: string | null;
  /** One used per run, in rotation. */
  bodies: string[];
  /** Empty means the parent's tags. */
  tags: string[];
  /** Empty means the parent's targets. */
  targets: string[];
  includeParentMedia: boolean;
  /** Null runs once. */
  repeatHours: number | null;
  maxRuns: number | null;
  endAt: string | null;
}

export interface Sequence {
  id: string;
  name: string;
  steps: SequenceStep[];
}

export interface SequenceUpsertRequest {
  id?: string | null;
  name: string;
  steps: SequenceStep[];
}

/** Either a saved sequence or a single step. */
export interface AddFollowUpsRequest {
  sequenceId?: string;
  step?: SequenceStep;
}

export interface PostFollowUp {
  id: string;
  step: SequenceStep;
  status: FollowUpStatus;
  nextRunAt: string | null;
  runCount: number;
  lastPostId: string | null;
  error: string | null;
}

/** One "do X after Y hours" automation rule requested for a target (issue #323). */
export interface AutomationRequest {
  action: AutomationAction;
  delayHours: number;
  /**
   * Repost from this other connector of the user's, on the target's {@link Capabilities.repostNetwork},
   * instead of the target's own. Repost only.
   */
  byConnectorId?: string | null;
}

/** A requested automation rule and its current state. */
export interface PostTargetAutomation {
  id: string;
  action: AutomationAction;
  delayHours: number;
  /** When this becomes due; null until the target it's attached to actually delivers. */
  dueAt: string | null;
  status: AutomationStatus;
  error: string | null;
  executedAt: string | null;
  /** The connector reposting from another account, or null for the target's own. */
  byConnectorId?: string | null;
}

export interface CreatePostResponse {
  postId: string;
  rootStatus: PostRootStatus;
}

export interface PostTargetStatus {
  targetId: string;
  platform: string;
  status: TargetStatus;
  externalId: string | null;
  externalUrl: string | null;
  error: string | null;
  attempts: number;
  /** Whether tags were included for this target. */
  includeTags: boolean;
  /** How many tags were dropped to fit an inline hashtag interpolation under the platform's character limit. */
  tagsOmitted: number;
  /** The content rating actually stored for this target, on platforms that can represent one. */
  rating: ContentRating | null;
  /** This target's post-delivery automation rules (issue #323), if any. */
  automations: PostTargetAutomation[] | null;
  /** Comments read back from the platform, oldest first. */
  comments?: PostTargetComment[] | null;
  /** When comments are next checked; null when they aren't (or no longer) watched. */
  commentsNextPollAt?: string | null;
  /** Why the last comment check failed, if it did. */
  commentsError?: string | null;
}

/** A comment someone left on a delivered target, read back from its platform. `text` is plain text. */
export interface PostTargetComment {
  id: string;
  authorName: string;
  authorUrl: string | null;
  text: string;
  url: string | null;
  postedAt: string | null;
}

/** A page of comments across all posts (`GET /api/posts/comments`), most recently fetched first. */
export interface CommentInbox {
  items: CommentInboxItem[];
  /** How many comments match the filters, across every page. */
  total: number;
  /** Comments fetched after this are unread; null when none have ever been marked read. */
  viewedAt: string | null;
  /** The newest fetch time regardless of filters: what to send to mark everything read. */
  newestFetchedAt: string | null;
  /** Every platform and post with comments, regardless of filters. */
  platforms: string[];
  posts: { postId: string; title: string }[];
}

export interface CommentInboxItem extends PostTargetComment {
  postId: string;
  postTitle: string;
  platform: string;
  fetchedAt: string;
}

export interface PostStatus {
  postId: string;
  rootStatus: PostRootStatus;
  targets: PostTargetStatus[];
  /** The post this one follows up (issue #36), if any. */
  parentPostId?: string | null;
  followUps?: PostFollowUp[] | null;
  title?: string | null;
  /** Nothing of this post has started going out, so it can still be edited (replaced). */
  canEdit?: boolean;
}

/** Authored content of a post (`GET /api/posts/{id}/content`), used to re-seed the compose form. */
export interface PostContent {
  title: string | null;
  description: string | null;
  htmlDescription: string | null;
  tags: string[];
  media: MediaRef[];
  templateId: string | null;
  variables: Record<string, string>;
  /**
   * Connector or destination ids the post targeted (used to re-tick the target checkboxes). See
   * {@link CreatePostRequest.targets}.
   */
  connectorIds: string[];
  postAt: string | null;
  /** The per-submission platform choices it was created with, keyed by connector id. */
  targetOptions: Record<string, Record<string, string>>;
  /** The per-target "include tags" choices it was created with, keyed by connector id. */
  targetIncludeTags: Record<string, boolean>;
  /** The per-target content ratings it was created with, keyed by connector id. */
  targetRating: Record<string, ContentRating>;
  /** The per-target automation rules (issue #323) it was created with, keyed by connector id. */
  targetAutomations: Record<string, AutomationRequest[]>;
  /** A draft's chosen sequence (issue #36). */
  sequenceId?: string | null;
}

/** Lightweight row from `GET /api/posts` (list / activity view, no per-target detail). */
export interface PostSummary {
  postId: string;
  rootStatus: PostRootStatus;
  title: string;
  platforms: string[];
  targetCount: number;
  deliveredCount: number;
  failedCount: number;
  createdAt: string;
  updatedAt: string;
  postAt: string | null;
  /** How many of this post's automation rules (issue #323) are still pending. */
  pendingAutomationCount: number;
  /** This post's pending automation rules with when each should run, for the calendar view. */
  pendingAutomations?: PendingAutomation[] | null;
  /** Nothing of this post has started going out, so it can still be edited (replaced). */
  canEdit?: boolean;
  /** How many comments have been read back across this post's targets. */
  commentCount?: number;
}

/** A pending automation rule placed on the calendar. */
export interface PendingAutomation {
  action: AutomationAction;
  platform: string;
  dueAt: string;
  /**
   * True when the target hasn't delivered yet, so `dueAt` is the post's scheduled (or creation)
   * time plus the rule's delay rather than a fixed due time.
   */
  estimated: boolean;
}

/** Result of `DELETE /api/posts/history`: how many posts were removed. */
export interface DeleteHistoryResponse {
  deletedCount: number;
}

// ---------------------------------------------------------------------------
// Triggers
// ---------------------------------------------------------------------------

export interface TriggerRegistrationRequest {
  sourceType: string;
  externalAccount: string;
  templateId?: string | null;
  targetConnectorId: string;
  notifyFrequencyHrs: number;
}

export interface Trigger {
  id: string;
  sourceType: string;
  externalAccount: string;
  templateId: string | null;
  targetConnectorId: string | null;
  notifyFrequencyHrs: number;
  lastFiredAt: string | null;
}

// ---------------------------------------------------------------------------
// Auth (oauth2-proxy /userinfo)
// ---------------------------------------------------------------------------

export interface UserInfo {
  user?: string;
  email?: string;
  preferredUsername?: string;
  /** Raw claims passthrough. */
  [key: string]: unknown;
}
