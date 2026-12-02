import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { CredentialSource, ServiceDefinition, UserConnector } from '../../core/models/api.models';
import { ConnectorsService } from '../../core/services/connectors.service';
import { ServicesService } from '../../core/services/services.service';
import { translocoTesting } from '../../../testing/transloco-testing';
import { ConnectorsComponent } from './connectors.component';

/**
 * Bluesky connects with OAuth or an app password. Once a connector's credential came from OAuth,
 * the editor hides the app-password field behind a link instead of offering both side by side.
 */
describe('ConnectorsComponent — connection mode', () => {
  const definition = (id: string, supportsOAuth: boolean): ServiceDefinition => ({
    id,
    name: id,
    enabled: true,
    configSchema: '{"Handle":{"label":"Handle","required":true}}',
    secureConfigSchema: '{"AppPassword":{"label":"App password","type":"password"}}',
    postOptionsSchema: null,
    platform: id,
    supportsTitle: false,
    supportsMedia: true,
    supportsThreads: true,
    maxContentLength: 300,
    supportsOAuth,
    supportsCookiePairing: false,
    supportsRating: true,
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
  });

  const connector = (
    platform: string,
    credentialSource: CredentialSource | null,
  ): UserConnector => ({
    id: `${platform}-1`,
    serviceDefinitionId: platform,
    platform,
    displayName: 'Mine',
    configJson: '{"Handle":"alice.bsky.social"}',
    enabled: true,
    defaultIncludeTags: true,
    defaultRating: null,
    credentialSource,
  });

  function render(c: UserConnector, supportsOAuth = true) {
    TestBed.configureTestingModule({
      imports: [ConnectorsComponent, translocoTesting()],
      providers: [
        { provide: ConnectorsService, useValue: { list: vi.fn().mockReturnValue(of([c])) } },
        {
          provide: ServicesService,
          useValue: { list: vi.fn().mockReturnValue(of([definition(c.platform, supportsOAuth)])) },
        },
      ],
    });
    const fixture = TestBed.createComponent(ConnectorsComponent);
    fixture.componentInstance.editConnector(c);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el, passwordField: () => el.querySelector('#sec-AppPassword') };
  }

  it('hides the app password on an OAuth-connected connector until asked for', () => {
    const { fixture, el, passwordField } = render(connector('BlueSky', CredentialSource.OAuth));

    expect(passwordField()).toBeNull();
    expect(el.textContent).toContain('Connected with Bluesky. No password is stored.');
    const reveal = [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Enter credentials manually instead'),
    );
    expect(reveal).toBeTruthy();

    reveal!.click();
    fixture.detectChanges();

    expect(passwordField()).not.toBeNull();
  });

  it('shows the app password as before when the credential was entered manually', () => {
    const { el, passwordField } = render(connector('BlueSky', CredentialSource.Manual));

    expect(passwordField()).not.toBeNull();
    expect(el.textContent).toContain('Authorise PostyFox to post on your behalf');
    expect(el.textContent).not.toContain('Enter credentials manually instead');
  });

  it('ignores an OAuth source on a platform without an OAuth flow', () => {
    const { passwordField } = render(connector('Other', CredentialSource.OAuth), false);

    expect(passwordField()).not.toBeNull();
  });
});
