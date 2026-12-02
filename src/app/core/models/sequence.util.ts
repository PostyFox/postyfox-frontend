import {
  ConnectorDestinationSummary,
  SequenceStep,
  SequenceStepAction,
  ServiceDefinition,
  UserConnector,
} from './api.models';

/** An account or destination a follow-up step can post to. */
export interface TargetOption {
  id: string;
  platform: string;
  label: string;
}

/** A target of the parent post, with its link once delivered. */
export interface ParentTarget {
  platform: string;
  externalUrl: string | null;
}

/** Platforms whose post links usually only open for members of the chat or server. */
const MEMBERS_ONLY_PLATFORMS = ['telegram', 'discordwh'];
const MEMBERS_ONLY_URL = /^https:\/\/(t\.me\/c\/|discord\.com\/channels\/)/i;
const PARENT_TAG = /\{(?:if\s+)?parent_post_([a-z0-9_]+)\}/g;

export function newStep(): SequenceStep {
  return {
    action: SequenceStepAction.Post,
    delayHours: 24,
    title: null,
    bodies: [''],
    tags: [],
    targets: [],
    includeParentMedia: false,
    repeatHours: null,
    maxRuns: null,
    endAt: null,
  };
}

/** Fills in what a step saved through the API may leave out. */
export function normaliseStep(step: SequenceStep): SequenceStep {
  return {
    ...step,
    bodies: step.bodies?.length ? step.bodies : [''],
    tags: step.tags ?? [],
    targets: step.targets ?? [],
  };
}

export function parentTag(platform: string): string {
  return `{parent_post_${platform.toLowerCase()}}`;
}

/** Mirrors core's step validation. */
export function isStepValid(step: SequenceStep): boolean {
  const inRange = (value: number | null, min: number) =>
    value != null && value >= min && value <= 8760;
  return (
    inRange(step.delayHours, 0) &&
    (step.repeatHours == null || inRange(step.repeatHours, 1)) &&
    (step.maxRuns == null || (Number.isInteger(step.maxRuns) && step.maxRuns >= 1)) &&
    (step.action === SequenceStepAction.Repost || step.bodies.some((b) => b.trim().length > 0))
  );
}

/**
 * Parent tags in a step whose link may not open for readers on another platform it posts to: a
 * members-only or non-http link. Without known parent targets (editing a saved sequence) the link
 * is judged by its platform, and a step posting to the parent's targets may reach any platform.
 */
export function restrictedLinkTags(
  step: SequenceStep,
  options: TargetOption[],
  parentTargets: ParentTarget[] | null,
): string[] {
  if (step.action !== SequenceStepAction.Post) return [];
  const destinations = step.targets.length
    ? options.filter((o) => step.targets.includes(o.id)).map((o) => o.platform.toLowerCase())
    : parentTargets?.map((t) => t.platform.toLowerCase());

  const text = [step.title ?? '', ...step.bodies].join('\n');
  const used = new Set([...text.matchAll(PARENT_TAG)].map((m) => m[1]));
  return [...used]
    .filter((platform) => {
      const urls = (parentTargets ?? [])
        .filter((t) => t.platform.toLowerCase() === platform && t.externalUrl)
        .map((t) => t.externalUrl!);
      const restricted = urls.length
        ? urls.some((url) => !/^https?:\/\//i.test(url) || MEMBERS_ONLY_URL.test(url))
        : MEMBERS_ONLY_PLATFORMS.includes(platform);
      return restricted && (!destinations || destinations.some((d) => d !== platform));
    })
    .map(parentTag);
}

/** Enabled single-destination connectors, plus each exposed destination of multi-target ones. */
export function targetOptions(
  connectors: UserConnector[],
  destinations: ConnectorDestinationSummary[],
  catalogue: ServiceDefinition[],
): TargetOption[] {
  const multi = new Set(catalogue.filter((s) => s.supportsMultipleTargets).map((s) => s.platform));
  return [
    ...connectors
      .filter((c) => c.enabled && !multi.has(c.platform))
      .map((c) => ({ id: c.id, platform: c.platform, label: c.displayName })),
    ...destinations.map((d) => ({
      id: d.id,
      platform: d.platform,
      label: `${d.connectorDisplayName} — ${d.name}`,
    })),
  ];
}
