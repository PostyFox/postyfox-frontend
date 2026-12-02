import { SequenceStepAction } from './api.models';
import { isStepValid, newStep, restrictedLinkTags } from './sequence.util';

const options = [
  { id: 'tg', platform: 'Telegram', label: 'Chat' },
  { id: 'bs', platform: 'BlueSky', label: 'Sky' },
];
const step = (body: string, targets: string[] = []) => ({ ...newStep(), bodies: [body], targets });

describe('restrictedLinkTags', () => {
  it('warns when a members-only platform is linked from another platform', () => {
    const s = step('See {parent_post_telegram} and {parent_post_bluesky}', ['bs']);
    expect(restrictedLinkTags(s, options, null)).toEqual(['{parent_post_telegram}']);
  });

  it('does not warn on the same platform, or for a public link', () => {
    expect(restrictedLinkTags(step('{parent_post_telegram}', ['tg']), options, null)).toEqual([]);
    const parent = [{ platform: 'Telegram', externalUrl: 'https://t.me/mychannel/5' }];
    expect(restrictedLinkTags(step('{parent_post_telegram}', ['bs']), options, parent)).toEqual([]);
  });

  it('judges delivered links by their URL', () => {
    const tag = (externalUrl: string) =>
      restrictedLinkTags(step('{parent_post_x}', ['bs']), options, [
        { platform: 'X', externalUrl },
      ]);
    expect(tag('https://x.com/i/status/1')).toEqual([]);
    expect(tag('at://did/post')).toEqual(['{parent_post_x}']);
    expect(tag('https://discord.com/channels/1/2/3')).toEqual(['{parent_post_x}']);
  });

  it("uses the parent's platforms when the step has no targets of its own", () => {
    const s = step('{parent_post_discordwh}');
    const discord = { platform: 'DiscordWH', externalUrl: null };
    expect(restrictedLinkTags(s, options, [discord])).toEqual([]);
    expect(
      restrictedLinkTags(s, options, [discord, { platform: 'BlueSky', externalUrl: null }]),
    ).toEqual(['{parent_post_discordwh}']);
    expect(restrictedLinkTags(s, options, null)).toEqual(['{parent_post_discordwh}']);
  });
});

describe('isStepValid', () => {
  it('requires text for a post but not a repost', () => {
    expect(isStepValid(step(' '))).toBe(false);
    expect(isStepValid(step('x'))).toBe(true);
    expect(isStepValid({ ...step(''), action: SequenceStepAction.Repost })).toBe(true);
  });

  it('enforces timing limits', () => {
    expect(isStepValid({ ...step('x'), delayHours: -1 })).toBe(false);
    expect(isStepValid({ ...step('x'), repeatHours: 0.5 })).toBe(false);
    expect(isStepValid({ ...step('x'), maxRuns: 0 })).toBe(false);
    expect(isStepValid({ ...step('x'), repeatHours: 24, maxRuns: 3 })).toBe(true);
  });
});
