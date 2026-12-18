import type { Mock, MockedObject } from 'vitest';
import { HttpResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';

import {
  AutomationAction,
  MediaCheckResultItem,
  MediaInfo,
  MediaRef,
  PostContent,
  TagPreset,
  ServiceDefinition,
  UserConnector,
  MediaFramingMode,
  ConnectorLimits,
} from '../../core/models/api.models';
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
import { ComposeComponent } from './compose.component';
import { translocoTesting } from '../../../testing/transloco-testing';

/**
 * Covers issue #335 (default image selection for multi-image posts): the default must be
 * changeable at any time before submit, deleting the default must promote the next remaining
 * image, and exactly one item is ever flagged default whenever media is attached.
 */
const profileSettings = { includeAdvertisingLine: false, useGravatar: false };

describe('ComposeComponent — default media selection', () => {
  afterEach(() => vi.unstubAllGlobals());

  const mastodonConnector: UserConnector = {
    id: 'conn-1',
    serviceDefinitionId: 'Mastodon',
    platform: 'Mastodon',
    displayName: 'My Mastodon',
    configJson: '{}',
    enabled: true,
    defaultIncludeTags: true,
    defaultRating: null,
    credentialSource: null,
  };

  const mastodonDefinition: ServiceDefinition = {
    id: 'Mastodon',
    name: 'Mastodon',
    enabled: true,
    configSchema: '{}',
    secureConfigSchema: null,
    postOptionsSchema: null,
    platform: 'Mastodon',
    supportsTitle: true,
    supportsMedia: true,
    supportsThreads: true,
    maxContentLength: 500,
    supportsOAuth: true,
    supportsCookiePairing: false,
    supportsRating: false,
    requiresRating: false,
    supportsTags: false,
    requiresTags: false,
    minTags: 0,
    requiresMedia: false,
    supportsTextOnly: false,
    warning: null,
    supportsMultipleTargets: false,
    supportsContentWarning: true,
    supportsRepost: true,
    supportsDelete: true,
  };

  let media: Pick<MockedObject<MediaService>, 'upload' | 'getLimits' | 'info' | 'content'>;
  let connectors: Pick<
    MockedObject<ConnectorsService>,
    'list' | 'listAllDestinations' | 'checkMedia' | 'limits'
  >;
  let router: Pick<MockedObject<Router>, 'getCurrentNavigation' | 'navigate'>;
  let uploadedRefs: MediaRef[];

  /** Uploads one file synchronously (the mocked services resolve inline) and flushes the fixture. */
  function upload(fixture: ComponentFixture<ComposeComponent>, name: string): Promise<void> {
    const file = new File(['x'], name, { type: 'image/png' });
    const ref: MediaRef = { container: 'media', key: `u/${name}`, contentType: 'image/png' };
    uploadedRefs.push(ref);
    media.upload.mockReturnValue(
      of(new HttpResponse({ body: ref, status: 200, statusText: 'OK' })),
    );
    fixture.componentInstance.onFilesSelected({
      target: { files: [file], value: '' },
    } as unknown as Event);
    // The pre-flight decodes image dimensions asynchronously before the upload starts.
    return fixture.whenStable().then(() => fixture.detectChanges());
  }

  function configure(
    prefill?: PostContent,
    checks: MediaCheckResultItem[] = [],
    info: MediaInfo = { size: 1234, width: 400, height: 1000 },
  ): ComponentFixture<ComposeComponent> {
    // Stub the pixel-dimension decode the upload pre-flight runs (the fake files aren't real images),
    // so it settles as a pending task and fixture.whenStable() can wait for it.
    // jsdom has no createImageBitmap, so stub the global rather than spying on it.
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn().mockResolvedValue({ width: 100, height: 100, close: () => undefined } as ImageBitmap),
    );

    uploadedRefs = [];
    media = {
      upload: vi.fn().mockName('MediaService.upload'),
      getLimits: vi.fn().mockName('MediaService.getLimits'),
      info: vi.fn().mockName('MediaService.info'),
      content: vi.fn().mockName('MediaService.content'),
    };
    media.getLimits.mockReturnValue(of({ maxUploadSizeBytes: null }));
    media.info.mockReturnValue(of(info));
    media.content.mockReturnValue(of(new Blob(['x'])));
    connectors = {
      list: vi.fn().mockName('ConnectorsService.list'),
      listAllDestinations: vi.fn().mockName('ConnectorsService.listAllDestinations'),
      checkMedia: vi.fn().mockName('ConnectorsService.checkMedia'),
      limits: vi.fn().mockName('ConnectorsService.limits'),
    };
    connectors.limits.mockReturnValue(throwError(() => new Error('no limits')));
    connectors.list.mockReturnValue(of([mastodonConnector]));
    connectors.listAllDestinations.mockReturnValue(of([]));
    connectors.checkMedia.mockReturnValue(of(checks));

    router = {
      getCurrentNavigation: vi.fn().mockName('Router.getCurrentNavigation'),
      navigate: vi.fn().mockName('Router.navigate'),
    };
    router.getCurrentNavigation.mockReturnValue(
      prefill
        ? ({ extras: { state: { prefill } } } as unknown as ReturnType<
            Router['getCurrentNavigation']
          >)
        : null,
    );

    TestBed.configureTestingModule({
      imports: [ComposeComponent, translocoTesting()],
      providers: [
        { provide: ConnectorsService, useValue: connectors },
        {
          provide: TemplatesService,
          useValue: {
            list: vi.fn().mockName('TemplatesService.list').mockReturnValue(of([])),
          },
        },
        { provide: SequencesService, useValue: { list: () => of([]) } },
        { provide: ProfileService, useValue: { getSettings: () => of(profileSettings) } },
        {
          provide: TagPresetsService,
          useValue: {
            list: vi.fn().mockName('TagPresetsService.list').mockReturnValue(of([])),
          },
        },
        {
          provide: TextTemplatesService,
          useValue: {
            list: vi.fn().mockName('TextTemplatesService.list').mockReturnValue(of([])),
          },
        },
        {
          provide: ServicesService,
          useValue: {
            list: vi
              .fn()
              .mockName('ServicesService.list')
              .mockReturnValue(of([mastodonDefinition])),
          },
        },
        {
          provide: PostsService,
          useValue: {
            create: vi.fn().mockName('PostsService.create'),
            updateDraft: vi.fn().mockName('PostsService.updateDraft'),
            publish: vi.fn().mockName('PostsService.publish'),
            list: vi.fn().mockName('PostsService.list'),
          },
        },
        { provide: MediaService, useValue: media },
        {
          provide: ToastService,
          useValue: {
            success: vi.fn().mockName('ToastService.success'),
            error: vi.fn().mockName('ToastService.error'),
            warning: vi.fn().mockName('ToastService.warning'),
          },
        },
        { provide: Router, useValue: router },
      ],
    });

    const fixture = TestBed.createComponent(ComposeComponent);
    fixture.detectChanges(); // resolves the constructor's forkJoin and (if any) applyPrefill
    return fixture;
  }

  it('flags the first uploaded image as the default', async () => {
    const fixture = configure();
    await upload(fixture, 'a.png');

    const items = fixture.componentInstance.mediaItems();
    expect(items.length).toBe(1);
    expect(items[0].isDefault).toBe(true);
  });

  it('does not disturb an existing default when later images are uploaded', async () => {
    const fixture = configure();
    await upload(fixture, 'a.png');
    await upload(fixture, 'b.png');
    await upload(fixture, 'c.png');

    const items = fixture.componentInstance.mediaItems();
    expect(items.map((i) => i.isDefault)).toEqual([true, false, false]);
  });

  it('lets the user change the default to any attached image at any time', async () => {
    const fixture = configure();
    await upload(fixture, 'a.png');
    await upload(fixture, 'b.png');
    await upload(fixture, 'c.png');

    fixture.componentInstance.setDefaultMedia(2);

    expect(fixture.componentInstance.mediaItems().map((i) => i.isDefault)).toEqual([
      false,
      false,
      true,
    ]);

    // And back again — nothing pins the choice once made.
    fixture.componentInstance.setDefaultMedia(0);
    expect(fixture.componentInstance.mediaItems().map((i) => i.isDefault)).toEqual([
      true,
      false,
      false,
    ]);
  });

  it('promotes the next remaining image when the default is deleted', async () => {
    const fixture = configure();
    await upload(fixture, 'a.png');
    await upload(fixture, 'b.png');
    await upload(fixture, 'c.png');
    fixture.componentInstance.setDefaultMedia(1); // b.png is default

    fixture.componentInstance.removeMedia(1); // delete it
    fixture.detectChanges();

    const items = fixture.componentInstance.mediaItems();
    expect(items.map((i) => i.name)).toEqual(['a.png', 'c.png']);
    expect(items.map((i) => i.isDefault)).toEqual([true, false]);
  });

  it('leaves the default untouched when a non-default image is deleted', async () => {
    const fixture = configure();
    await upload(fixture, 'a.png');
    await upload(fixture, 'b.png');
    await upload(fixture, 'c.png');
    fixture.componentInstance.setDefaultMedia(2); // c.png is default

    fixture.componentInstance.removeMedia(0); // delete a.png, not the default
    fixture.detectChanges();

    const items = fixture.componentInstance.mediaItems();
    expect(items.map((i) => i.name)).toEqual(['b.png', 'c.png']);
    expect(items.map((i) => i.isDefault)).toEqual([false, true]);
  });

  it('leaves no default at all once the last image is removed, and re-defaults cleanly on re-upload', async () => {
    const fixture = configure();
    await upload(fixture, 'a.png');
    fixture.componentInstance.removeMedia(0);
    fixture.detectChanges();

    expect(fixture.componentInstance.mediaItems()).toEqual([]);

    await upload(fixture, 'b.png');
    expect(fixture.componentInstance.mediaItems()[0].isDefault).toBe(true);
  });

  it('restores the default flagged in prefilled content (edit draft / post again)', () => {
    const prefillMedia: MediaRef[] = [
      { container: 'media', key: 'u/a.png', contentType: 'image/png', isDefault: false },
      { container: 'media', key: 'u/b.png', contentType: 'image/png', isDefault: true },
    ];
    const fixture = configure({
      title: null,
      description: null,
      htmlDescription: null,
      tags: [],
      media: prefillMedia,
      templateId: null,
      variables: {},
      connectorIds: ['conn-1'],
      postAt: null,
      targetOptions: {},
      targetIncludeTags: {},
      targetRating: {},
      targetAutomations: {},
    });

    expect(fixture.componentInstance.mediaItems().map((i) => i.isDefault)).toEqual([false, true]);
  });

  it('falls back to the first item when prefilled content carries no default at all', () => {
    const prefillMedia: MediaRef[] = [
      { container: 'media', key: 'u/a.png', contentType: 'image/png', isDefault: false },
      { container: 'media', key: 'u/b.png', contentType: 'image/png', isDefault: false },
    ];
    const fixture = configure({
      title: null,
      description: null,
      htmlDescription: null,
      tags: [],
      media: prefillMedia,
      templateId: null,
      variables: {},
      connectorIds: ['conn-1'],
      postAt: null,
      targetOptions: {},
      targetIncludeTags: {},
      targetRating: {},
      targetAutomations: {},
    });

    expect(fixture.componentInstance.mediaItems().map((i) => i.isDefault)).toEqual([true, false]);
  });

  describe('media on a reopened post', () => {
    const reopened = (ref: Partial<MediaRef> = {}): PostContent => ({
      title: null,
      description: null,
      htmlDescription: null,
      tags: [],
      media: [{ container: 'media', key: 'u/tall.png', contentType: 'image/png', ...ref }],
      templateId: null,
      variables: {},
      connectorIds: ['conn-1'],
      postAt: null,
      targetOptions: {},
      targetIncludeTags: {},
      targetRating: {},
      targetAutomations: {},
    });
    const portraitLimits = {
      connectorId: 'conn-1',
      platform: 'Mastodon',
      displayName: 'My Mastodon',
      willResize: false,
      imageMinAspectRatio: 0.8,
      imageMaxAspectRatio: 1.91,
    } as MediaCheckResultItem;

    it('is checked against platform limits, so pad and crop are required as on a new post', () => {
      const fixture = configure(reopened(), [portraitLimits]);
      const c = fixture.componentInstance;
      fixture.detectChanges();

      expect(connectors.checkMedia).toHaveBeenCalledWith({
        connectorIds: ['conn-1'],
        fileSize: 1234,
        mimeType: 'image/png',
        width: 400,
        height: 1000,
      });
      expect(c.framingIssues()).toEqual(['tall.png']);
      const crop = (fixture.nativeElement as HTMLElement).querySelector('#crop-0');
      expect((crop as HTMLInputElement).disabled).toBe(false);
      // The image itself is only downloaded once an editor needs it.
      expect(media.content).not.toHaveBeenCalled();

      c.setFramingMode(0, MediaFramingMode.Crop);
      fixture.detectChanges();

      expect(media.content).toHaveBeenCalledTimes(1);
      expect(
        (fixture.nativeElement as HTMLElement).querySelector('app-crop-editor'),
      ).not.toBeNull();
    });

    it('decodes the image itself when the server could not measure it', async () => {
      const fixture = configure(reopened(), [], { size: 1234, width: null, height: null });

      await vi.waitFor(() => {
        const item = fixture.componentInstance.mediaItems()[0];
        expect([item.width, item.height]).toEqual([100, 100]);
      });
    });

    it('restores the focal point and lets it be changed without pad or crop', () => {
      const fixture = configure(reopened({ focalPoint: { x: 0.2, y: 0.3 } }));
      const c = fixture.componentInstance;
      fixture.detectChanges();
      const root = fixture.nativeElement as HTMLElement;
      expect(root.textContent).toContain('Change focal point');

      c.toggleFocal(0);
      fixture.detectChanges();

      expect(root.querySelector('app-focal-point-editor')).not.toBeNull();
      expect(c.mediaItems()[0].framing).toBeNull();
      expect(c['buildBody']().media?.[0].focalPoint).toEqual({ x: 0.2, y: 0.3 });
    });
  });

  /** The "Media" card specifically — several other cards reuse the same `.border.rounded` row styling. */
  function mediaCard(fixture: ComponentFixture<ComposeComponent>): HTMLElement {
    const cards = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('.card'),
    ) as HTMLElement[];
    const card = cards.find((c) => c.querySelector('.card-title')?.textContent?.trim() === 'Media');
    if (!card) throw new Error('Media card not found');
    return card;
  }

  it('renders a "Default" badge on the default item and a "Set as default" button on the others', async () => {
    const fixture = configure();
    await upload(fixture, 'a.png');
    await upload(fixture, 'b.png');

    const rows = mediaCard(fixture).querySelectorAll('.border.rounded');
    expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain('Default');
    expect(rows[0].textContent).not.toContain('Set as default');
    expect(rows[1].textContent).not.toContain('Default');
    expect(rows[1].textContent).toContain('Set as default');

    const setDefaultButton = Array.from(rows[1].querySelectorAll('button')).find((b) =>
      (b as HTMLElement).textContent?.includes('Set as default'),
    ) as HTMLButtonElement;
    setDefaultButton.click();
    fixture.detectChanges();

    expect(rows[0].textContent).not.toContain('Default');
    expect(rows[0].textContent).toContain('Set as default');
    expect(rows[1].textContent).toContain('Default');
    expect(rows[1].textContent).not.toContain('Set as default');
  });

  it('shows no "Set as default" control at all with only one image attached', async () => {
    const fixture = configure();
    await upload(fixture, 'a.png');

    expect(mediaCard(fixture).textContent).not.toContain('Set as default');
  });

  it('says when the advertising line will not fit, without counting it against the author', async () => {
    const fixture = configure();
    const compose = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    compose.includeAdvertisingLine.set(true);
    compose.toggleTarget(compose.selectableTargets()[0].selectionId);

    const line = '\n\nSent using PostyFox https://postyfox.com'.length;
    compose.description.set('a'.repeat(500 - line));
    expect(compose.advertisingDropped()).toBe(false);

    compose.description.set('a'.repeat(500 - line + 1));
    expect(compose.advertisingDropped()).toBe(true);
    expect(compose.overLimit()).toBe(false);

    compose.includeAdvertisingLine.set(false);
    expect(compose.advertisingDropped()).toBe(false);
  });

  it('treats an over-long post as a thread, not over the limit, where the author chose one', async () => {
    const fixture = configure();
    const compose = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    const target = compose.selectableTargets()[0];
    compose.toggleTarget(target.selectionId);
    compose.description.set('a'.repeat(501));
    expect(compose.overLimit()).toBe(true);
    expect(compose.threadTargets()).toEqual([]);

    compose.patchTargetOption(target.selectionId, 'Thread', 'split');
    fixture.detectChanges();
    expect(compose.overLimit()).toBe(false);
    expect(compose.threadTargets()).toEqual([target.displayName]);
    expect(fixture.nativeElement.textContent).toContain('posted there as a thread');

    compose.description.set('a'.repeat(500));
    expect(compose.threadTargets()).toEqual([]);
  });

  it("counts a thread against the instance's live limit", async () => {
    const fixture = configure();
    connectors.limits.mockReturnValue(of({ maxContentLength: 1000 } as ConnectorLimits));
    const compose = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    const target = compose.selectableTargets()[0];
    compose.toggleTarget(target.selectionId);
    compose.patchTargetOption(target.selectionId, 'Thread', 'split');
    fixture.detectChanges();

    expect(connectors.limits).toHaveBeenCalledExactlyOnceWith(target.connectorId);
    compose.description.set('a'.repeat(600));
    expect(compose.effectiveMaxLength()).toBe(1000);
    expect(compose.threadTargets()).toEqual([]);
    compose.description.set('a'.repeat(1001));
    expect(compose.threadTargets()).toEqual([target.displayName]);
    expect(compose.overLimit()).toBe(false);
  });
});

/**
 * Covers issue #333 (faster upload feedback): a file over the gateway's reported cap
 * (`GET /api/media/limits`) is rejected the moment it's selected — no request at all, so it never
 * reaches `MediaService.upload` — instead of only failing after a full, possibly slow, transfer.
 */
describe('ComposeComponent — client-side upload size cap', () => {
  afterEach(() => vi.unstubAllGlobals());

  const connector: UserConnector = {
    id: 'conn-1',
    serviceDefinitionId: 'Mastodon',
    platform: 'Mastodon',
    displayName: 'My Mastodon',
    configJson: '{}',
    enabled: true,
    defaultIncludeTags: true,
    defaultRating: null,
    credentialSource: null,
  };

  const definition: ServiceDefinition = {
    id: 'Mastodon',
    name: 'Mastodon',
    enabled: true,
    configSchema: '{}',
    secureConfigSchema: null,
    postOptionsSchema: null,
    platform: 'Mastodon',
    supportsTitle: true,
    supportsMedia: true,
    supportsThreads: true,
    maxContentLength: 500,
    supportsOAuth: true,
    supportsCookiePairing: false,
    supportsRating: false,
    requiresRating: false,
    supportsTags: false,
    requiresTags: false,
    minTags: 0,
    requiresMedia: false,
    supportsTextOnly: false,
    warning: null,
    supportsMultipleTargets: false,
    supportsContentWarning: true,
    supportsRepost: true,
    supportsDelete: true,
  };

  let media: Pick<MockedObject<MediaService>, 'upload' | 'getLimits' | 'info' | 'content'>;

  function configure(maxUploadSizeBytes: number | null): ComponentFixture<ComposeComponent> {
    // Stub the pixel-dimension decode the upload pre-flight runs (the fake files aren't real images),
    // so it settles as a pending task and fixture.whenStable() can wait for it.
    // jsdom has no createImageBitmap, so stub the global rather than spying on it.
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn().mockResolvedValue({ width: 100, height: 100, close: () => undefined } as ImageBitmap),
    );

    media = {
      upload: vi.fn().mockName('MediaService.upload'),
      getLimits: vi.fn().mockName('MediaService.getLimits'),
      info: vi.fn().mockName('MediaService.info'),
      content: vi.fn().mockName('MediaService.content'),
    };
    media.getLimits.mockReturnValue(of({ maxUploadSizeBytes }));

    const connectors = {
      list: vi.fn().mockName('ConnectorsService.list'),
      listAllDestinations: vi.fn().mockName('ConnectorsService.listAllDestinations'),
      checkMedia: vi.fn().mockName('ConnectorsService.checkMedia'),
    };
    connectors.list.mockReturnValue(of([connector]));
    connectors.listAllDestinations.mockReturnValue(of([]));
    connectors.checkMedia.mockReturnValue(of([]));

    const router = {
      getCurrentNavigation: vi.fn().mockName('Router.getCurrentNavigation'),
      navigate: vi.fn().mockName('Router.navigate'),
    };
    router.getCurrentNavigation.mockReturnValue(null);

    TestBed.configureTestingModule({
      imports: [ComposeComponent, translocoTesting()],
      providers: [
        { provide: ConnectorsService, useValue: connectors },
        {
          provide: TemplatesService,
          useValue: {
            list: vi.fn().mockName('TemplatesService.list').mockReturnValue(of([])),
          },
        },
        { provide: SequencesService, useValue: { list: () => of([]) } },
        { provide: ProfileService, useValue: { getSettings: () => of(profileSettings) } },
        {
          provide: TagPresetsService,
          useValue: {
            list: vi.fn().mockName('TagPresetsService.list').mockReturnValue(of([])),
          },
        },
        {
          provide: TextTemplatesService,
          useValue: {
            list: vi.fn().mockName('TextTemplatesService.list').mockReturnValue(of([])),
          },
        },
        {
          provide: ServicesService,
          useValue: {
            list: vi
              .fn()
              .mockName('ServicesService.list')
              .mockReturnValue(of([definition])),
          },
        },
        {
          provide: PostsService,
          useValue: {
            create: vi.fn().mockName('PostsService.create'),
            updateDraft: vi.fn().mockName('PostsService.updateDraft'),
            publish: vi.fn().mockName('PostsService.publish'),
            list: vi.fn().mockName('PostsService.list'),
          },
        },
        { provide: MediaService, useValue: media },
        {
          provide: ToastService,
          useValue: {
            success: vi.fn().mockName('ToastService.success'),
            error: vi.fn().mockName('ToastService.error'),
            warning: vi.fn().mockName('ToastService.warning'),
          },
        },
        { provide: Router, useValue: router },
      ],
    });

    const fixture = TestBed.createComponent(ComposeComponent);
    fixture.detectChanges();
    return fixture;
  }

  function select(
    fixture: ComponentFixture<ComposeComponent>,
    name: string,
    size: number,
  ): Promise<void> {
    const file = new File([new Uint8Array(size)], name, { type: 'image/png' });
    fixture.componentInstance.onFilesSelected({
      target: { files: [file], value: '' },
    } as unknown as Event);
    // The pre-flight decodes image dimensions asynchronously before the upload starts.
    return fixture.whenStable().then(() => fixture.detectChanges());
  }

  it('rejects an oversized file immediately, without ever calling MediaService.upload', async () => {
    const fixture = configure(1000000);
    await select(fixture, 'big.png', 2000000);

    const tasks = fixture.componentInstance.uploadTasks();
    expect(tasks.length).toBe(1);
    expect(tasks[0].status).toBe('error');
    expect(tasks[0].error).toContain('exceeds');
    expect(media.upload).not.toHaveBeenCalled();
  });

  it('uploads a file within the cap as normal', async () => {
    const fixture = configure(1000000);
    media.upload.mockReturnValue(
      of(
        new HttpResponse({
          body: { container: 'media', key: 'u/ok.png', contentType: 'image/png' },
          status: 200,
          statusText: 'OK',
        }),
      ),
    );

    await select(fixture, 'ok.png', 500000);

    expect(media.upload).toHaveBeenCalled();
    expect(fixture.componentInstance.uploadTasks().length).toBe(0);
    expect(fixture.componentInstance.mediaItems().length).toBe(1);
  });

  it('applies no cap at all when the endpoint reports none configured', async () => {
    const fixture = configure(null);
    media.upload.mockReturnValue(
      of(
        new HttpResponse({
          body: { container: 'media', key: 'u/huge.png', contentType: 'image/png' },
          status: 200,
          statusText: 'OK',
        }),
      ),
    );

    await select(fixture, 'huge.png', 500000000);

    expect(media.upload).toHaveBeenCalled();
  });

  it('retrying an oversized file re-applies the cap rather than forcing the upload through', async () => {
    const fixture = configure(1000000);
    await select(fixture, 'big.png', 2000000);

    const id = fixture.componentInstance.uploadTasks()[0].id;
    fixture.componentInstance.retryUpload(id);
    fixture.detectChanges();

    expect(fixture.componentInstance.uploadTasks()[0].status).toBe('error');
    expect(media.upload).not.toHaveBeenCalled();
  });
});

/**
 * Covers issue #387 (Instagram): a platform that declares `requiresMedia` (Instagram has no
 * text-only post type) blocks submission until at least one media item is attached, surfaced the
 * same way `requiresTags`/`requiresRating` already are for other platforms.
 */
describe('ComposeComponent — media-required platforms (Instagram)', () => {
  const igConnector: UserConnector = {
    id: 'conn-ig',
    serviceDefinitionId: 'Instagram',
    platform: 'Instagram',
    displayName: 'My Instagram',
    configJson: '{}',
    enabled: true,
    defaultIncludeTags: true,
    defaultRating: null,
    credentialSource: null,
  };

  const igDefinition: ServiceDefinition = {
    id: 'Instagram',
    name: 'Instagram',
    enabled: true,
    configSchema: '{}',
    secureConfigSchema: null,
    postOptionsSchema: null,
    platform: 'Instagram',
    supportsTitle: false,
    supportsMedia: true,
    supportsThreads: false,
    maxContentLength: 2200,
    supportsOAuth: true,
    supportsCookiePairing: false,
    supportsRating: false,
    requiresRating: false,
    supportsTags: false,
    requiresTags: false,
    minTags: 0,
    requiresMedia: true,
    supportsTextOnly: false,
    warning: null,
    supportsMultipleTargets: false,
    supportsContentWarning: false,
    supportsRepost: false,
    supportsDelete: false,
  };

  function configure(): ComponentFixture<ComposeComponent> {
    const media = {
      upload: vi.fn().mockName('MediaService.upload'),
      getLimits: vi.fn().mockName('MediaService.getLimits'),
      info: vi.fn().mockName('MediaService.info'),
      content: vi.fn().mockName('MediaService.content'),
    };
    media.getLimits.mockReturnValue(of({ maxUploadSizeBytes: null }));

    const connectors = {
      list: vi.fn().mockName('ConnectorsService.list'),
      listAllDestinations: vi.fn().mockName('ConnectorsService.listAllDestinations'),
      checkMedia: vi.fn().mockName('ConnectorsService.checkMedia'),
    };
    connectors.list.mockReturnValue(of([igConnector]));
    connectors.listAllDestinations.mockReturnValue(of([]));
    connectors.checkMedia.mockReturnValue(of([]));

    const router = {
      getCurrentNavigation: vi.fn().mockName('Router.getCurrentNavigation'),
      navigate: vi.fn().mockName('Router.navigate'),
    };
    router.getCurrentNavigation.mockReturnValue(null);

    TestBed.configureTestingModule({
      imports: [ComposeComponent, translocoTesting()],
      providers: [
        { provide: ConnectorsService, useValue: connectors },
        {
          provide: TemplatesService,
          useValue: {
            list: vi.fn().mockName('TemplatesService.list').mockReturnValue(of([])),
          },
        },
        { provide: SequencesService, useValue: { list: () => of([]) } },
        { provide: ProfileService, useValue: { getSettings: () => of(profileSettings) } },
        {
          provide: TagPresetsService,
          useValue: {
            list: vi.fn().mockName('TagPresetsService.list').mockReturnValue(of([])),
          },
        },
        {
          provide: TextTemplatesService,
          useValue: {
            list: vi.fn().mockName('TextTemplatesService.list').mockReturnValue(of([])),
          },
        },
        {
          provide: ServicesService,
          useValue: {
            list: vi
              .fn()
              .mockName('ServicesService.list')
              .mockReturnValue(of([igDefinition])),
          },
        },
        {
          provide: PostsService,
          useValue: {
            create: vi.fn().mockName('PostsService.create'),
            updateDraft: vi.fn().mockName('PostsService.updateDraft'),
            publish: vi.fn().mockName('PostsService.publish'),
            list: vi.fn().mockName('PostsService.list'),
          },
        },
        { provide: MediaService, useValue: media },
        {
          provide: ToastService,
          useValue: {
            success: vi.fn().mockName('ToastService.success'),
            error: vi.fn().mockName('ToastService.error'),
            warning: vi.fn().mockName('ToastService.warning'),
          },
        },
        { provide: Router, useValue: router },
      ],
    });

    const fixture = TestBed.createComponent(ComposeComponent);
    fixture.detectChanges();
    fixture.componentInstance.toggleTarget(igConnector.id);
    fixture.detectChanges();
    return fixture;
  }

  it('blocks submission when a media-required target has no media attached', () => {
    const fixture = configure();

    expect(fixture.componentInstance.mediaRequiredIssues()).toEqual(['My Instagram']);
    expect(fixture.componentInstance.canSubmit()).toBe(false);
  });

  it('allows submission once media is attached', () => {
    const fixture = configure();
    fixture.componentInstance.mediaItems.set([
      {
        ref: { container: 'media', key: 'u/a.png', contentType: 'image/png' },
        name: 'a.png',
        alt: '',
        mimeType: 'image/png',
        isDefault: true,
      },
    ]);
    fixture.detectChanges();

    expect(fixture.componentInstance.mediaRequiredIssues()).toEqual([]);
  });

  // ----- aspect-ratio framing (issue #39) -----

  function withTallImage(fixture: ComponentFixture<ComposeComponent>): void {
    fixture.componentInstance.mediaLimitsByConnector.set({
      [igConnector.id]: {
        connectorId: igConnector.id,
        platform: 'Instagram',
        displayName: 'My Instagram',
        willResize: false,
        imageSizeLimit: null,
        videoSizeLimit: null,
        maxMediaAttachments: 10,
        imageMaxWidth: 1440,
        imageMaxHeight: 1800,
        videoMaxWidth: null,
        videoMaxHeight: null,
        imageMinAspectRatio: 0.8,
        imageMaxAspectRatio: 1.91,
      },
    });
    fixture.componentInstance.mediaItems.set([
      {
        ref: { container: 'media', key: 'u/tall.png', contentType: 'image/png' },
        name: 'tall.png',
        alt: '',
        mimeType: 'image/png',
        isDefault: true,
        width: 400,
        height: 1000,
        previewUrl: 'blob:tall',
      },
    ]);
    fixture.detectChanges();
  }

  it('blocks submission until an image outside the platform shape is padded or cropped', () => {
    const fixture = configure();
    withTallImage(fixture);
    const c = fixture.componentInstance;

    expect(c.framingInfo()[0].targets.map((t) => t.displayName)).toEqual(['My Instagram']);
    expect(c.framingIssues()).toEqual(['tall.png']);
    expect(c.canSubmit()).toBe(false);

    c.setFramingMode(0, MediaFramingMode.Pad);
    expect(c.framingIssues()).toEqual([]);
  });

  it('starts a crop at the largest centred region the platform accepts', () => {
    const fixture = configure();
    withTallImage(fixture);
    const c = fixture.componentInstance;

    c.setFramingMode(0, MediaFramingMode.Crop);

    // 400 wide at 4:5 → 500 tall of 1000: the middle half.
    expect(c.mediaItems()[0].framing).toEqual({
      mode: MediaFramingMode.Crop,
      crop: { x: 0, y: 0.25, width: 1, height: 0.5 },
      aspectRatio: null,
    });
  });

  it('sends the framing choice with the media ref', () => {
    const fixture = configure();
    withTallImage(fixture);
    const c = fixture.componentInstance;
    c.setPadBackground(0, '#112233');

    const body = c['buildBody']();

    expect(body.media?.[0].framing).toEqual({
      mode: MediaFramingMode.Pad,
      background: '#112233',
      aspectRatio: null,
    });
  });

  describe('mixed-shape carousel', () => {
    const image = (name: string, width?: number, height?: number) => ({
      ref: { container: 'media', key: `u/${name}`, contentType: 'image/png' },
      name,
      alt: '',
      isDefault: false,
      width,
      height,
      previewUrl: `blob:${name}`,
    });

    it('warns, without blocking, when images differ in shape from the first', () => {
      const fixture = configure();
      withTallImage(fixture); // loads the Instagram limits
      const c = fixture.componentInstance;
      c.mediaItems.set([
        image('first.png', 1000, 1000),
        image('same.png', 500, 500),
        image('wide.png', 1500, 1000),
      ]);
      fixture.detectChanges();

      expect(c.carouselMismatch()).toEqual({ first: 'first.png', files: ['wide.png'] });
      expect((fixture.nativeElement as HTMLElement).textContent).toContain(
        'Instagram will crop some of these images',
      );
      expect(c.framingIssues()).toEqual([]);
    });

    it('judges shapes after pad or crop', () => {
      const fixture = configure();
      withTallImage(fixture);
      const c = fixture.componentInstance;
      c.mediaItems.set([image('first.png', 800, 1000), image('tall.png', 400, 1000)]);
      expect(c.carouselMismatch()).toBeNull(); // still awaiting the pad/crop choice

      // Both bring 0.4 up to 4:5, the first image's shape.
      c.setFramingMode(1, MediaFramingMode.Pad);
      expect(c.carouselMismatch()).toBeNull();
      c.setFramingMode(1, MediaFramingMode.Crop);
      expect(c.carouselMismatch()).toBeNull();

      c.setCrop(1, { x: 0, y: 0, width: 1, height: 0.4 });
      expect(c.carouselMismatch()?.files).toEqual(['tall.png']);
    });

    it('pads or crops an in-range image to the shape of the first by default', () => {
      const fixture = configure();
      withTallImage(fixture);
      const c = fixture.componentInstance;
      c.mediaItems.set([image('first.png', 1000, 1000), image('wide.png', 1500, 1000)]);

      c.setFramingMode(1, MediaFramingMode.Pad);
      expect(c.mediaItems()[1].framing?.aspectRatio).toBe(1);
      expect(c.carouselMismatch()).toBeNull();

      c.setFramingMode(1, MediaFramingMode.Crop);
      const crop = c.mediaItems()[1].framing?.crop;
      expect(crop?.width).toBeCloseTo(2 / 3);
      expect(crop?.height).toBe(1);
      expect(c.carouselMismatch()).toBeNull();
    });

    it('lets the shape be changed, and warns again when it no longer matches', () => {
      const fixture = configure();
      withTallImage(fixture);
      const c = fixture.componentInstance;
      c.mediaItems.set([image('first.png', 1500, 1000), image('square.png', 1000, 1000)]);
      c.setFramingMode(1, MediaFramingMode.Pad);
      c.setPadBackground(1, '#112233');
      fixture.detectChanges();
      const select = (fixture.nativeElement as HTMLElement).querySelector('#shape-1');
      expect(
        Array.from(select!.querySelectorAll('option')).map((o) => o.textContent?.trim()),
      ).toEqual([
        'Any accepted shape',
        'Same as first image',
        'Square (1:1)',
        'Portrait (4:5)',
        'Landscape (1.91:1)',
      ]);

      c.setFramingShape(1, 0.8);

      expect(c.mediaItems()[1].framing).toEqual({
        mode: MediaFramingMode.Pad,
        background: '#112233',
        aspectRatio: 0.8,
      });
      expect(c.carouselMismatch()?.files).toEqual(['square.png']);
    });

    it('says nothing for a single image, unknown shapes, or when Instagram is not selected', () => {
      const fixture = configure();
      withTallImage(fixture);
      const c = fixture.componentInstance;
      c.mediaItems.set([image('a.png', 1000, 1000)]);
      expect(c.carouselMismatch()).toBeNull();

      c.mediaItems.set([image('clip.mp4'), image('b.png', 1500, 1000)]);
      expect(c.carouselMismatch()).toBeNull();

      c.mediaItems.set([image('a.png', 1000, 1000), image('b.png', 1500, 1000)]);
      expect(c.carouselMismatch()).not.toBeNull();
      c.selectedTargets.set(new Set());
      expect(c.carouselMismatch()).toBeNull();
    });
  });

  it('keeps the focal point independent of pad and crop', () => {
    const fixture = configure();
    withTallImage(fixture);
    const c = fixture.componentInstance;

    c.setFocalPoint(0, { x: 0.25, y: 0.75 });
    c.setFramingMode(0, MediaFramingMode.Crop);
    c.clearFraming(0);

    const ref = c['buildBody']().media?.[0];
    expect(ref?.framing).toBeNull();
    expect(ref?.focalPoint).toEqual({ x: 0.25, y: 0.75 });
  });

  it('needs no framing for an image already inside the platform shape', () => {
    const fixture = configure();
    withTallImage(fixture);
    const c = fixture.componentInstance;
    c.mediaItems.update((m) => m.map((x) => ({ ...x, width: 1000, height: 1000 })));

    expect(c.framingIssues()).toEqual([]);
  });

  it('shows the pad and crop choice on an out-of-range image', () => {
    const fixture = configure();
    withTallImage(fixture);
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';

    expect(text).toContain('Outside the shape My Instagram accepts');
    expect(text).toContain('Choose how to fit these images');
  });
});

/** FurAffinity posts a journal when no image is attached: no tags, rating or image required. */
describe('ComposeComponent — text-only posts (FurAffinity journals)', () => {
  const faConnector: UserConnector = {
    id: 'conn-fa',
    serviceDefinitionId: 'FurAffinity',
    platform: 'FurAffinity',
    displayName: 'My FA',
    configJson: '{}',
    enabled: true,
    defaultIncludeTags: true,
    defaultRating: null,
    credentialSource: null,
  };

  const faDefinition: ServiceDefinition = {
    id: 'FurAffinity',
    name: 'FurAffinity',
    enabled: true,
    configSchema: '{}',
    secureConfigSchema: null,
    postOptionsSchema: null,
    platform: 'FurAffinity',
    supportsTitle: true,
    supportsMedia: true,
    supportsThreads: false,
    maxContentLength: null,
    supportsOAuth: false,
    supportsCookiePairing: true,
    supportsRating: true,
    requiresRating: true,
    supportsTags: true,
    requiresTags: true,
    minTags: 1,
    requiresMedia: false,
    supportsTextOnly: true,
    warning: null,
    supportsMultipleTargets: false,
    supportsContentWarning: false,
    supportsRepost: false,
    supportsDelete: false,
  };

  function configure(): ComponentFixture<ComposeComponent> {
    const media = {
      upload: vi.fn().mockName('MediaService.upload'),
      getLimits: vi.fn().mockName('MediaService.getLimits'),
      info: vi.fn().mockName('MediaService.info'),
      content: vi.fn().mockName('MediaService.content'),
    };
    media.getLimits.mockReturnValue(of({ maxUploadSizeBytes: null }));
    const connectors = {
      list: vi.fn().mockName('ConnectorsService.list'),
      listAllDestinations: vi.fn().mockName('ConnectorsService.listAllDestinations'),
      checkMedia: vi.fn().mockName('ConnectorsService.checkMedia'),
    };
    connectors.list.mockReturnValue(of([faConnector]));
    connectors.listAllDestinations.mockReturnValue(of([]));
    connectors.checkMedia.mockReturnValue(of([]));
    const router = {
      getCurrentNavigation: vi.fn().mockName('Router.getCurrentNavigation'),
      navigate: vi.fn().mockName('Router.navigate'),
    };
    router.getCurrentNavigation.mockReturnValue(null);

    TestBed.configureTestingModule({
      imports: [ComposeComponent, translocoTesting()],
      providers: [
        { provide: ConnectorsService, useValue: connectors },
        {
          provide: TemplatesService,
          useValue: {
            list: vi.fn().mockName('TemplatesService.list').mockReturnValue(of([])),
          },
        },
        { provide: SequencesService, useValue: { list: () => of([]) } },
        { provide: ProfileService, useValue: { getSettings: () => of(profileSettings) } },
        {
          provide: TagPresetsService,
          useValue: {
            list: vi.fn().mockName('TagPresetsService.list').mockReturnValue(of([])),
          },
        },
        {
          provide: TextTemplatesService,
          useValue: {
            list: vi.fn().mockName('TextTemplatesService.list').mockReturnValue(of([])),
          },
        },
        {
          provide: ServicesService,
          useValue: {
            list: vi
              .fn()
              .mockName('ServicesService.list')
              .mockReturnValue(of([faDefinition])),
          },
        },
        {
          provide: PostsService,
          useValue: {
            create: vi.fn().mockName('PostsService.create'),
            updateDraft: vi.fn().mockName('PostsService.updateDraft'),
            publish: vi.fn().mockName('PostsService.publish'),
            list: vi.fn().mockName('PostsService.list'),
          },
        },
        { provide: MediaService, useValue: media },
        {
          provide: ToastService,
          useValue: {
            success: vi.fn().mockName('ToastService.success'),
            error: vi.fn().mockName('ToastService.error'),
            warning: vi.fn().mockName('ToastService.warning'),
          },
        },
        { provide: Router, useValue: router },
      ],
    });

    const fixture = TestBed.createComponent(ComposeComponent);
    fixture.detectChanges();
    fixture.componentInstance.toggleTarget(faConnector.id);
    fixture.detectChanges();
    return fixture;
  }

  it('waives tags, rating and image for a post with no media, keeping the title check', () => {
    const cmp = configure().componentInstance;

    expect(cmp.tagsRequiredIssues()).toEqual([]);
    expect(cmp.ratingRequiredIssues()).toEqual([]);
    expect(cmp.furAffinityIssues()).toEqual(['Add a title.']);

    cmp.title.set('News');
    expect(cmp.furAffinityIssues()).toEqual([]);
  });

  it('requires tags, rating and the image checks once media is attached', () => {
    const cmp = configure().componentInstance;
    cmp.title.set('Art');
    cmp.mediaItems.set([
      {
        ref: { container: 'media', key: 'u/a.webp', contentType: 'image/webp' },
        name: 'a.webp',
        alt: '',
        mimeType: 'image/webp',
        isDefault: true,
      },
    ]);

    expect(cmp.tagsRequiredIssues()).toEqual(['My FA']);
    expect(cmp.ratingRequiredIssues()).toEqual(['My FA']);
    expect(cmp.furAffinityIssues()).toEqual([
      'Use a JPEG, PNG, or GIF image for the default image.',
      'Add at least three tags of three or more characters.',
    ]);
  });
});

/** Artconomy needs five distinct tags and one image for a submission; text-only posts become journals. */
describe('ComposeComponent — Artconomy', () => {
  const acConnector: UserConnector = {
    id: 'conn-ac',
    serviceDefinitionId: 'Artconomy',
    platform: 'Artconomy',
    displayName: 'My AC',
    configJson: '{}',
    enabled: true,
    defaultIncludeTags: true,
    defaultRating: null,
    credentialSource: null,
  };

  const acDefinition: ServiceDefinition = {
    id: 'Artconomy',
    name: 'Artconomy',
    enabled: true,
    configSchema: '{}',
    secureConfigSchema: null,
    postOptionsSchema: null,
    platform: 'Artconomy',
    supportsTitle: true,
    supportsMedia: true,
    supportsThreads: false,
    maxContentLength: 2000,
    supportsOAuth: false,
    supportsCookiePairing: true,
    supportsRating: true,
    requiresRating: true,
    supportsTags: true,
    requiresTags: true,
    minTags: 5,
    requiresMedia: false,
    supportsTextOnly: true,
    warning: null,
    supportsMultipleTargets: false,
    supportsContentWarning: false,
    supportsRepost: false,
    supportsDelete: false,
  };

  function image(name: string, mimeType = 'image/png') {
    return {
      ref: { container: 'media', key: `u/${name}`, contentType: mimeType },
      name,
      alt: '',
      mimeType,
    } as ReturnType<ComposeComponent['mediaItems']>[number];
  }

  function configure(): ComponentFixture<ComposeComponent> {
    const media = {
      upload: vi.fn().mockName('MediaService.upload'),
      getLimits: vi
        .fn()
        .mockName('MediaService.getLimits')
        .mockReturnValue(of({ maxUploadSizeBytes: null })),
    };
    const connectors = {
      list: vi
        .fn()
        .mockName('ConnectorsService.list')
        .mockReturnValue(of([acConnector])),
      listAllDestinations: vi
        .fn()
        .mockName('ConnectorsService.listAllDestinations')
        .mockReturnValue(of([])),
      checkMedia: vi.fn().mockName('ConnectorsService.checkMedia').mockReturnValue(of([])),
    };
    const router = {
      getCurrentNavigation: vi.fn().mockName('Router.getCurrentNavigation').mockReturnValue(null),
      navigate: vi.fn().mockName('Router.navigate'),
    };

    TestBed.configureTestingModule({
      imports: [ComposeComponent, translocoTesting()],
      providers: [
        { provide: ConnectorsService, useValue: connectors },
        {
          provide: TemplatesService,
          useValue: {
            list: vi.fn().mockName('TemplatesService.list').mockReturnValue(of([])),
          },
        },
        { provide: SequencesService, useValue: { list: () => of([]) } },
        { provide: ProfileService, useValue: { getSettings: () => of(profileSettings) } },
        {
          provide: TagPresetsService,
          useValue: {
            list: vi.fn().mockName('TagPresetsService.list').mockReturnValue(of([])),
          },
        },
        {
          provide: TextTemplatesService,
          useValue: {
            list: vi.fn().mockName('TextTemplatesService.list').mockReturnValue(of([])),
          },
        },
        {
          provide: ServicesService,
          useValue: {
            list: vi
              .fn()
              .mockName('ServicesService.list')
              .mockReturnValue(of([acDefinition])),
          },
        },
        {
          provide: PostsService,
          useValue: {
            create: vi.fn().mockName('PostsService.create'),
            updateDraft: vi.fn().mockName('PostsService.updateDraft'),
            publish: vi.fn().mockName('PostsService.publish'),
            list: vi.fn().mockName('PostsService.list'),
          },
        },
        { provide: MediaService, useValue: media },
        {
          provide: ToastService,
          useValue: {
            success: vi.fn().mockName('ToastService.success'),
            error: vi.fn().mockName('ToastService.error'),
            warning: vi.fn().mockName('ToastService.warning'),
          },
        },
        { provide: Router, useValue: router },
      ],
    });

    const fixture = TestBed.createComponent(ComposeComponent);
    fixture.detectChanges();
    fixture.componentInstance.toggleTarget(acConnector.id);
    fixture.detectChanges();
    return fixture;
  }

  it('waives the tag minimum for a journal, but needs a title', () => {
    const cmp = configure().componentInstance;

    expect(cmp.tagsRequiredIssues()).toEqual([]);
    expect(cmp.artconomyIssues()).toEqual([
      'Add a title: a post with no image becomes a journal, which needs one.',
    ]);

    cmp.title.set('News');
    expect(cmp.artconomyIssues()).toEqual([]);
    expect(cmp.canSubmit()).toBe(true);
  });

  it('needs five distinct tags once an image is attached', () => {
    const cmp = configure().componentInstance;
    cmp.mediaItems.set([image('a.png')]);

    cmp.tags.set('fox, art, Fox, sketch, ');
    expect(cmp.distinctTagCount()).toBe(3);
    expect(cmp.tagsRequiredIssues()).toEqual(['My AC']);

    cmp.tags.set('fox, art, sketch, digital, commission');
    expect(cmp.tagsRequiredIssues()).toEqual([]);
  });

  it('rejects more than one image and over-long titles before posting', () => {
    const cmp = configure().componentInstance;
    cmp.title.set('x'.repeat(101));
    cmp.mediaItems.set([image('a.png'), image('b.png')]);

    expect(cmp.artconomyIssues()).toEqual([
      'Keep the title to 100 characters or fewer.',
      'Attach only one image: an Artconomy submission is a single file.',
    ]);
    expect(cmp.canSubmit()).toBe(false);
  });

  it('accepts a WebP image', () => {
    const cmp = configure().componentInstance;
    cmp.mediaItems.set([image('a.webp', 'image/webp')]);
    expect(cmp.artconomyIssues()).toEqual([]);
  });
});

/** DeviantArt uploads one image (the default) and takes only JPEG, PNG or GIF. */
describe('ComposeComponent — DeviantArt', () => {
  const daConnector: UserConnector = {
    id: 'conn-da',
    serviceDefinitionId: 'DeviantArt',
    platform: 'DeviantArt',
    displayName: 'My DA',
    configJson: '{}',
    enabled: true,
    defaultIncludeTags: true,
    defaultRating: null,
    credentialSource: null,
  };

  const daDefinition: ServiceDefinition = {
    id: 'DeviantArt',
    name: 'DeviantArt',
    enabled: true,
    configSchema: '{}',
    secureConfigSchema: null,
    postOptionsSchema: null,
    platform: 'DeviantArt',
    supportsTitle: true,
    supportsMedia: true,
    supportsThreads: false,
    maxContentLength: null,
    supportsOAuth: true,
    supportsCookiePairing: false,
    supportsRating: true,
    requiresRating: true,
    supportsTags: true,
    requiresTags: false,
    minTags: 0,
    requiresMedia: true,
    supportsTextOnly: false,
    warning: null,
    supportsMultipleTargets: false,
    supportsContentWarning: false,
    supportsRepost: false,
    supportsDelete: false,
  };

  function image(name: string, mimeType = 'image/png', isDefault = false) {
    return {
      ref: { container: 'media', key: `u/${name}`, contentType: mimeType },
      name,
      alt: '',
      mimeType,
      isDefault,
    } as ReturnType<ComposeComponent['mediaItems']>[number];
  }

  function configure(): ComposeComponent {
    TestBed.configureTestingModule({
      imports: [ComposeComponent, translocoTesting()],
      providers: [
        {
          provide: ConnectorsService,
          useValue: {
            list: vi.fn().mockReturnValue(of([daConnector])),
            listAllDestinations: vi.fn().mockReturnValue(of([])),
            checkMedia: vi.fn().mockReturnValue(of([])),
          },
        },
        { provide: TemplatesService, useValue: { list: vi.fn().mockReturnValue(of([])) } },
        { provide: SequencesService, useValue: { list: () => of([]) } },
        { provide: ProfileService, useValue: { getSettings: () => of(profileSettings) } },
        { provide: TagPresetsService, useValue: { list: vi.fn().mockReturnValue(of([])) } },
        { provide: TextTemplatesService, useValue: { list: vi.fn().mockReturnValue(of([])) } },
        {
          provide: ServicesService,
          useValue: { list: vi.fn().mockReturnValue(of([daDefinition])) },
        },
        {
          provide: PostsService,
          useValue: { create: vi.fn(), updateDraft: vi.fn(), publish: vi.fn(), list: vi.fn() },
        },
        {
          provide: MediaService,
          useValue: {
            upload: vi.fn(),
            getLimits: vi.fn().mockReturnValue(of({ maxUploadSizeBytes: null })),
          },
        },
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } },
        {
          provide: Router,
          useValue: { getCurrentNavigation: vi.fn().mockReturnValue(null), navigate: vi.fn() },
        },
      ],
    });

    const fixture = TestBed.createComponent(ComposeComponent);
    fixture.detectChanges();
    fixture.componentInstance.toggleTarget(daConnector.id);
    fixture.detectChanges();
    return fixture.componentInstance;
  }

  it('rejects a WebP default image before posting', () => {
    const cmp = configure();
    cmp.mediaItems.set([image('a.webp', 'image/webp')]);

    expect(cmp.deviantArtIssues()).toEqual([
      'Use a JPEG, PNG, or GIF image for the default image.',
    ]);
    expect(cmp.canSubmit()).toBe(false);
  });

  it('checks only the default image when several are attached', () => {
    const cmp = configure();
    cmp.mediaItems.set([image('a.webp', 'image/webp'), image('b.gif', 'image/gif', true)]);
    expect(cmp.deviantArtIssues()).toEqual([]);

    cmp.mediaItems.set([image('a.png'), image('b.webp', 'image/webp', true)]);
    expect(cmp.deviantArtIssues()).toHaveLength(1);
  });

  it('has no issues without media (the generic media check covers that)', () => {
    const cmp = configure();
    expect(cmp.deviantArtIssues()).toEqual([]);
    expect(cmp.mediaRequiredIssues()).toEqual(['My DA']);
  });

  /** What the media check reports for an image-only, single-file platform like DeviantArt. */
  function imageOnlyLimits(cmp: ComposeComponent) {
    cmp.mediaLimitsByConnector.set({
      'conn-da': {
        connectorId: 'conn-da',
        platform: 'DeviantArt',
        displayName: 'My DA',
        willResize: false,
        imageSizeLimit: null,
        videoSizeLimit: null,
        maxMediaAttachments: 1,
        imageMaxWidth: null,
        imageMaxHeight: null,
        videoMaxWidth: null,
        videoMaxHeight: null,
        supportedMimeTypes: ['image/jpeg', 'image/png', 'image/gif'],
      },
    });
  }

  it('blocks a video for an image-only target until it converts to GIF', () => {
    const cmp = configure();
    imageOnlyLimits(cmp);
    cmp.mediaItems.set([image('clip.mp4', 'video/mp4', true)]);

    expect(cmp.videoUnsupportedTargets().map((t) => t.displayName)).toEqual(['My DA']);
    // Covered by the video warning rather than repeated as an image-type issue.
    expect(cmp.deviantArtIssues()).toEqual([]);
    expect(cmp.canSubmit()).toBe(false);

    cmp.patchTargetOption('conn-da', 'VideoAsGif', 'true');
    expect(cmp.videoUnsupportedTargets()).toEqual([]);
  });

  it('ignores a video that a single-file platform would not send', () => {
    const cmp = configure();
    imageOnlyLimits(cmp);
    cmp.mediaItems.set([image('a.png', 'image/png', true), image('clip.mp4', 'video/mp4')]);
    expect(cmp.videoUnsupportedTargets()).toEqual([]);
  });

  it('does not warn for a platform that takes video', () => {
    const cmp = configure();
    imageOnlyLimits(cmp);
    cmp.mediaLimitsByConnector.update((all) => ({
      'conn-da': { ...all['conn-da'], supportedMimeTypes: ['image/jpeg', 'video/mp4'] },
    }));
    cmp.mediaItems.set([image('clip.mp4', 'video/mp4', true)]);
    expect(cmp.videoUnsupportedTargets()).toEqual([]);
  });
});

describe('ComposeComponent — text template picker', () => {
  const templates = [
    { id: 't1', name: 'Signature', defaultValue: 'Thanks for looking!', connectorValues: {} },
    { id: 't2', name: 'Commissions', defaultValue: 'Slots open now', connectorValues: {} },
    { id: 't3', name: 'Ko-fi', defaultValue: 'Tip jar link', connectorValues: {} },
  ];

  const mastodonConnector: UserConnector = {
    id: 'conn-1',
    serviceDefinitionId: 'Mastodon',
    platform: 'Mastodon',
    displayName: 'My Mastodon',
    configJson: '{}',
    enabled: true,
    defaultIncludeTags: true,
    defaultRating: null,
    credentialSource: null,
  };

  const mastodonDefinition: ServiceDefinition = {
    id: 'Mastodon',
    name: 'Mastodon',
    enabled: true,
    configSchema: '{}',
    secureConfigSchema: null,
    postOptionsSchema: null,
    platform: 'Mastodon',
    supportsTitle: true,
    supportsMedia: true,
    supportsThreads: true,
    maxContentLength: 500,
    supportsOAuth: true,
    supportsCookiePairing: false,
    supportsRating: false,
    requiresRating: false,
    supportsTags: false,
    requiresTags: false,
    minTags: 0,
    requiresMedia: false,
    supportsTextOnly: false,
    warning: null,
    supportsMultipleTargets: false,
    supportsContentWarning: true,
    supportsRepost: true,
    supportsDelete: true,
  };

  let tagPresetsService: { list: ReturnType<typeof vi.fn>; upsert: ReturnType<typeof vi.fn> };
  let toast: {
    success: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
    warning: ReturnType<typeof vi.fn>;
  };

  function configure(presets: TagPreset[] = []): ComponentFixture<ComposeComponent> {
    tagPresetsService = { list: vi.fn().mockReturnValue(of(presets)), upsert: vi.fn() };
    toast = { success: vi.fn(), error: vi.fn(), warning: vi.fn() };
    TestBed.configureTestingModule({
      imports: [ComposeComponent, translocoTesting()],
      providers: [
        {
          provide: ConnectorsService,
          useValue: {
            list: vi.fn().mockReturnValue(of([mastodonConnector])),
            listAllDestinations: vi.fn().mockReturnValue(of([])),
            checkMedia: vi.fn().mockReturnValue(of([])),
          },
        },
        { provide: TemplatesService, useValue: { list: vi.fn().mockReturnValue(of([])) } },
        { provide: SequencesService, useValue: { list: () => of([]) } },
        { provide: ProfileService, useValue: { getSettings: () => of(profileSettings) } },
        { provide: TagPresetsService, useValue: tagPresetsService },
        {
          provide: TextTemplatesService,
          useValue: { list: vi.fn().mockReturnValue(of(templates)) },
        },
        {
          provide: ServicesService,
          useValue: { list: vi.fn().mockReturnValue(of([mastodonDefinition])) },
        },
        { provide: PostsService, useValue: { list: vi.fn() } },
        {
          provide: MediaService,
          useValue: { getLimits: vi.fn().mockReturnValue(of({ maxUploadSizeBytes: null })) },
        },
        { provide: ToastService, useValue: toast },
        provideRouter([]),
      ],
    });
    const fixture = TestBed.createComponent(ComposeComponent);
    fixture.detectChanges();
    return fixture;
  }

  function textarea(fixture: ComponentFixture<ComposeComponent>): HTMLTextAreaElement {
    return fixture.nativeElement.querySelector('#desc');
  }

  it('renders one picker button instead of a chip per template', () => {
    const fixture = configure();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelectorAll('[data-bs-toggle="dropdown"]').length).toBeGreaterThan(0);
    expect(el.querySelectorAll('.picker-list .dropdown-item[title]').length).toBe(3);
  });

  it('sorts templates by name and filters on name or default value', () => {
    const c = configure().componentInstance;
    expect(c.filteredTextTemplates().map((t) => t.name)).toEqual([
      'Commissions',
      'Ko-fi',
      'Signature',
    ]);
    c.textTemplateFilter.set('sig');
    expect(c.filteredTextTemplates().map((t) => t.name)).toEqual(['Signature']);
    c.textTemplateFilter.set('TIP JAR');
    expect(c.filteredTextTemplates().map((t) => t.name)).toEqual(['Ko-fi']);
    c.textTemplateFilter.set('nothing like this');
    expect(c.filteredTextTemplates()).toEqual([]);
  });

  it('appends with a separating space when the description has not been focused', () => {
    const c = configure().componentInstance;
    c.description.set('New piece');
    c.insertTextTemplate('Signature');
    expect(c.description()).toBe('New piece {{tt:Signature}}');
  });

  it('inserts at the caret position the description had when it lost focus', () => {
    const fixture = configure();
    const c = fixture.componentInstance;
    c.description.set('Hello world');
    fixture.detectChanges();
    const ta = textarea(fixture);
    ta.value = 'Hello world';
    ta.setSelectionRange(5, 5);
    ta.dispatchEvent(new Event('blur'));
    c.insertTextTemplate('Signature');
    expect(c.description()).toBe('Hello {{tt:Signature}} world');
  });

  it('replaces a selected range', () => {
    const fixture = configure();
    const c = fixture.componentInstance;
    c.description.set('Hello PLACEHOLDER!');
    fixture.detectChanges();
    const ta = textarea(fixture);
    ta.value = 'Hello PLACEHOLDER!';
    ta.setSelectionRange(6, 17);
    ta.dispatchEvent(new Event('blur'));
    c.insertTextTemplate('Ko-fi');
    expect(c.description()).toBe('Hello {{tt:Ko-fi}}!');
  });

  it('clears the filter after inserting', () => {
    const c = configure().componentInstance;
    c.textTemplateFilter.set('sig');
    c.insertTextTemplate('Signature');
    expect(c.textTemplateFilter()).toBe('');
  });

  describe('tag presets', () => {
    const presets: TagPreset[] = [
      { id: 'p1', name: 'Fox art', tags: ['fox', 'digital art', 'illustration'] },
      { id: 'p2', name: 'Commissions', tags: ['commission', 'open'] },
    ];

    it('filters presets on name or tag, sorted by name', () => {
      const c = configure(presets).componentInstance;
      expect(c.filteredTagPresets().map((p) => p.name)).toEqual(['Commissions', 'Fox art']);
      c.tagPresetFilter.set('ILLUS');
      expect(c.filteredTagPresets().map((p) => p.name)).toEqual(['Fox art']);
    });

    it('replaces the tags when a preset is applied', () => {
      const c = configure(presets).componentInstance;
      c.tags.set('old, stuff');
      c.applyTagPreset('p2');
      expect(c.tags()).toBe('commission, open');
    });

    it('adds a preset to the current tags without duplicates', () => {
      const c = configure(presets).componentInstance;
      c.tags.set('Fox, sketch');
      c.addTagPreset('p1');
      expect(c.tags()).toBe('Fox, sketch, digital art, illustration');
    });

    it('saves the current tags as a new preset', () => {
      const c = configure(presets).componentInstance;
      const saved = { id: 'p3', name: 'Stream', tags: ['live', 'twitch'] };
      tagPresetsService.upsert.mockReturnValue(of(saved));
      c.tags.set('live, twitch');
      c.newPresetName.set('  Stream ');
      c.saveTagPreset();
      expect(tagPresetsService.upsert).toHaveBeenCalledWith({
        id: null,
        name: 'Stream',
        tags: ['live', 'twitch'],
      });
      expect(c.tagPresetList().map((p) => p.id)).toContain('p3');
      expect(c.newPresetName()).toBe('');
      expect(c.tagPresetId()).toBe('p3');
      expect(toast.success).toHaveBeenCalled();
    });

    it('updates the existing preset when the name matches, case-insensitively', () => {
      const c = configure(presets).componentInstance;
      tagPresetsService.upsert.mockReturnValue(
        of({ id: 'p2', name: 'commissions', tags: ['slots'] }),
      );
      c.tags.set('slots');
      c.newPresetName.set('commissions');
      expect(c.presetNameMatch()?.id).toBe('p2');
      c.saveTagPreset();
      expect(tagPresetsService.upsert).toHaveBeenCalledWith({
        id: 'p2',
        name: 'commissions',
        tags: ['slots'],
      });
      expect(c.tagPresetList().filter((p) => p.id === 'p2')).toEqual([
        { id: 'p2', name: 'commissions', tags: ['slots'] },
      ]);
    });

    it('does not save without tags or a name, and reports a failed save', () => {
      const c = configure(presets).componentInstance;
      c.newPresetName.set('Empty');
      c.saveTagPreset();
      expect(tagPresetsService.upsert).not.toHaveBeenCalled();

      tagPresetsService.upsert.mockReturnValue(throwError(() => new Error('boom')));
      c.tags.set('a, b');
      c.saveTagPreset();
      expect(toast.error).toHaveBeenCalled();
      expect(c.savingPreset()).toBe(false);
    });

    it('offers the presets menu and save form even with no presets yet', () => {
      const fixture = configure([]);
      const el: HTMLElement = fixture.nativeElement;
      expect(el.querySelector('#newPresetName')).not.toBeNull();
    });
  });
});

describe('ComposeComponent — reposts from other accounts', () => {
  const connector = (id: string, platform: string, displayName: string): UserConnector => ({
    id,
    serviceDefinitionId: platform,
    platform,
    displayName,
    configJson: '{}',
    enabled: true,
    defaultIncludeTags: true,
    defaultRating: null,
    credentialSource: null,
  });
  const definition = (
    platform: string,
    repostNetwork: string | null,
    repostsByUrl = true,
  ): ServiceDefinition => ({
    id: platform,
    name: platform,
    enabled: true,
    configSchema: '{}',
    secureConfigSchema: null,
    postOptionsSchema: null,
    platform,
    supportsTitle: false,
    supportsMedia: true,
    supportsThreads: false,
    maxContentLength: 500,
    supportsOAuth: true,
    supportsCookiePairing: false,
    supportsRating: false,
    requiresRating: false,
    supportsTags: false,
    requiresTags: false,
    minTags: 0,
    requiresMedia: false,
    supportsTextOnly: false,
    warning: null,
    supportsMultipleTargets: false,
    supportsContentWarning: false,
    supportsRepost: true,
    supportsDelete: true,
    repostNetwork,
    repostsByUrl,
  });
  const mastodon = connector('conn-m', 'Mastodon', 'Main');
  const akkoma = connector('conn-a', 'Akkoma', 'Alt');
  const bluesky = connector('conn-b', 'BlueSky', 'Sky');
  const studiofed = connector('conn-s', 'Studiofed', 'Photos');
  const studiofedAlt = connector('conn-s2', 'Studiofed', 'Photos alt');

  function configure(prefill?: PostContent): ComponentFixture<ComposeComponent> {
    const router = {
      getCurrentNavigation: vi.fn().mockName('Router.getCurrentNavigation'),
      navigate: vi.fn().mockName('Router.navigate'),
    };
    router.getCurrentNavigation.mockReturnValue(
      prefill
        ? ({ extras: { state: { prefill } } } as unknown as ReturnType<
            Router['getCurrentNavigation']
          >)
        : null,
    );
    TestBed.configureTestingModule({
      imports: [ComposeComponent, translocoTesting()],
      providers: [
        {
          provide: ConnectorsService,
          useValue: {
            list: () => of([mastodon, akkoma, bluesky, studiofed, studiofedAlt]),
            listAllDestinations: () => of([]),
            checkMedia: () => of([]),
          },
        },
        { provide: TemplatesService, useValue: { list: () => of([]) } },
        { provide: SequencesService, useValue: { list: () => of([]) } },
        { provide: ProfileService, useValue: { getSettings: () => of(profileSettings) } },
        { provide: TagPresetsService, useValue: { list: () => of([]) } },
        { provide: TextTemplatesService, useValue: { list: () => of([]) } },
        {
          provide: ServicesService,
          useValue: {
            list: () =>
              of([
                definition('Mastodon', 'fediverse'),
                definition('Akkoma', 'fediverse'),
                definition('BlueSky', 'atproto'),
                definition('Studiofed', 'fediverse', false),
              ]),
          },
        },
        { provide: PostsService, useValue: { create: vi.fn(), list: vi.fn() } },
        {
          provide: MediaService,
          useValue: { upload: vi.fn(), getLimits: () => of({ maxUploadSizeBytes: null }) },
        },
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } },
        { provide: Router, useValue: router },
      ],
    });
    const fixture = TestBed.createComponent(ComposeComponent);
    fixture.detectChanges();
    return fixture;
  }

  function rowFor(fixture: ComponentFixture<ComposeComponent>, connectorId: string) {
    return fixture.componentInstance
      .automationByTarget()
      .find((r) => r.target.connectorId === connectorId)!;
  }

  it('offers only the other accounts on the same network', () => {
    const fixture = configure();
    fixture.componentInstance.toggleTarget(mastodon.id);
    fixture.detectChanges();

    expect(rowFor(fixture, mastodon.id).reposters.map((r) => r.connector.id)).toEqual([akkoma.id]);
    expect(fixture.nativeElement.textContent).toContain('Also repost from your other accounts');
  });

  it('offers Fediverse accounts for a Studiofed post, but Studiofed accounts only for Studiofed posts', () => {
    const fixture = configure();
    fixture.componentInstance.toggleTarget(studiofed.id);
    fixture.componentInstance.toggleTarget(mastodon.id);
    fixture.detectChanges();

    expect(rowFor(fixture, studiofed.id).reposters.map((r) => r.connector.id)).toEqual([
      mastodon.id,
      akkoma.id,
      studiofedAlt.id,
    ]);
    expect(rowFor(fixture, mastodon.id).reposters.map((r) => r.connector.id)).toEqual([akkoma.id]);
  });

  it('sends each chosen account as a repost rule with its delay in hours', () => {
    const fixture = configure();
    const c = fixture.componentInstance;
    c.toggleTarget(mastodon.id);
    c.setAutomationAction(mastodon.id, AutomationAction.Delete);
    c.setReposter(mastodon.id, akkoma.id, true);
    c.setReposterDelay(mastodon.id, akkoma.id, 15);

    expect(c['buildBody']().targetAutomations).toEqual({
      [mastodon.id]: [
        { action: AutomationAction.Delete, delayHours: 6 },
        { action: AutomationAction.Repost, delayHours: 0.25, byConnectorId: akkoma.id },
      ],
    });
  });

  it('blocks a repost delay that is not positive', () => {
    const fixture = configure();
    const c = fixture.componentInstance;
    c.toggleTarget(mastodon.id);
    c.setReposter(mastodon.id, akkoma.id, true);
    c.setReposterDelay(mastodon.id, akkoma.id, 0);

    expect(c.automationDelayIssues()).toEqual(['Main']);
  });

  it('drops an account once unticked', () => {
    const fixture = configure();
    const c = fixture.componentInstance;
    c.toggleTarget(mastodon.id);
    c.setReposter(mastodon.id, akkoma.id, true);
    c.setReposter(mastodon.id, akkoma.id, false);

    expect(c['buildBody']().targetAutomations).toBeNull();
  });

  it('restores reposts from other accounts when a draft is loaded', () => {
    const fixture = configure({
      title: null,
      description: null,
      htmlDescription: null,
      tags: [],
      media: [],
      templateId: null,
      variables: {},
      connectorIds: [mastodon.id],
      postAt: null,
      targetOptions: {},
      targetIncludeTags: {},
      targetRating: {},
      targetAutomations: {
        [mastodon.id]: [
          { action: AutomationAction.Repost, delayHours: 0.5, byConnectorId: akkoma.id },
        ],
      },
    });

    const row = rowFor(fixture, mastodon.id);
    expect(row.rule).toBeNull();
    expect(row.reposters).toEqual([{ connector: akkoma, minutes: 30 }]);
  });
});

describe('ComposeComponent — editing a pending post', () => {
  const mastodon: UserConnector = {
    id: 'conn-m',
    serviceDefinitionId: 'Mastodon',
    platform: 'Mastodon',
    displayName: 'Main',
    configJson: '{}',
    enabled: true,
    defaultIncludeTags: true,
    defaultRating: null,
    credentialSource: null,
  };
  const definition: ServiceDefinition = {
    id: 'Mastodon',
    name: 'Mastodon',
    enabled: true,
    configSchema: '{}',
    secureConfigSchema: null,
    postOptionsSchema: null,
    platform: 'Mastodon',
    supportsTitle: false,
    supportsMedia: true,
    supportsThreads: false,
    maxContentLength: 500,
    supportsOAuth: true,
    supportsCookiePairing: false,
    supportsRating: false,
    requiresRating: false,
    supportsTags: false,
    requiresTags: false,
    minTags: 0,
    requiresMedia: false,
    supportsTextOnly: false,
    warning: null,
    supportsMultipleTargets: false,
    supportsContentWarning: false,
    supportsRepost: true,
    supportsDelete: true,
    repostNetwork: null,
    repostsByUrl: true,
  };
  const postAt = '2030-01-02T03:04:00.000Z';
  const prefill: PostContent = {
    title: 'Before',
    description: 'Body',
    htmlDescription: null,
    tags: [],
    media: [],
    templateId: null,
    variables: {},
    connectorIds: [mastodon.id],
    postAt,
    targetOptions: {},
    targetIncludeTags: {},
    targetRating: {},
    targetAutomations: {},
  };

  let posts: { create: Mock; replace: Mock; list: Mock };
  let router: { getCurrentNavigation: Mock; navigate: Mock };

  function configure(): ComponentFixture<ComposeComponent> {
    posts = { create: vi.fn(), replace: vi.fn(), list: vi.fn() };
    router = { getCurrentNavigation: vi.fn(), navigate: vi.fn() };
    router.getCurrentNavigation.mockReturnValue({
      extras: { state: { prefill, replacesPostId: 'old-post' } },
    });
    TestBed.configureTestingModule({
      imports: [ComposeComponent, translocoTesting()],
      providers: [
        {
          provide: ConnectorsService,
          useValue: {
            list: () => of([mastodon]),
            listAllDestinations: () => of([]),
            checkMedia: () => of([]),
          },
        },
        { provide: TemplatesService, useValue: { list: () => of([]) } },
        { provide: SequencesService, useValue: { list: () => of([]) } },
        { provide: ProfileService, useValue: { getSettings: () => of(profileSettings) } },
        { provide: TagPresetsService, useValue: { list: () => of([]) } },
        { provide: TextTemplatesService, useValue: { list: () => of([]) } },
        { provide: ServicesService, useValue: { list: () => of([definition]) } },
        { provide: PostsService, useValue: posts },
        {
          provide: MediaService,
          useValue: { upload: vi.fn(), getLimits: () => of({ maxUploadSizeBytes: null }) },
        },
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } },
        { provide: Router, useValue: router },
      ],
    });
    const fixture = TestBed.createComponent(ComposeComponent);
    fixture.detectChanges();
    return fixture;
  }

  it('keeps the schedule and hides "Save draft"', () => {
    const fixture = configure();
    const c = fixture.componentInstance;

    expect(c.scheduleEnabled()).toBe(true);
    expect(new Date(c.postAt()).toISOString()).toBe(postAt);
    expect(fixture.nativeElement.textContent).not.toContain('Save draft');
  });

  it('replaces the original post on submit instead of creating another', () => {
    const fixture = configure();
    posts.replace.mockReturnValue(of({ postId: 'new-post', rootStatus: 0 }));
    fixture.componentInstance.title.set('After');

    fixture.componentInstance.submit();

    expect(posts.create).not.toHaveBeenCalled();
    expect(posts.replace).toHaveBeenCalledWith(
      'old-post',
      expect.objectContaining({ title: 'After', targets: [mastodon.id] }),
    );
    expect(router.navigate).toHaveBeenCalledWith(['/posts', 'new-post']);
  });

  it('stays on the form if the original has started sending', () => {
    const fixture = configure();
    posts.replace.mockReturnValue(
      throwError(() => ({ status: 409, error: { error: 'too late' } })),
    );

    fixture.componentInstance.submit();

    expect(router.navigate).not.toHaveBeenCalled();
    expect(fixture.componentInstance.submitting()).toBe(false);
  });
});
