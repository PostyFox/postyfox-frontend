import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { UrlTree, convertToParamMap, provideRouter } from '@angular/router';
import { AccountService } from '../services/account.service';
import { accessGuard } from './access.guard';

describe('accessGuard', () => {
  let account: AccountService;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient()] });
    account = TestBed.inject(AccountService);
    account.accounts.set([
      { userId: 'me', email: 'me@example.com', isSelf: true },
      { userId: 'owner', email: 'owner@example.com', isSelf: false },
    ]);
  });

  function run(params: Record<string, string> = {}) {
    const route = { queryParamMap: convertToParamMap(params) } as never;
    return TestBed.runInInjectionContext(() => accessGuard(route, {} as never));
  }

  it('allows your own account', () => {
    account.activeAccountId.set(null);
    expect(run()).toBe(true);
  });

  it('redirects while acting as another account', () => {
    account.activeAccountId.set('owner');
    expect((run() as UrlTree).toString()).toBe('/dashboard');
  });

  it('switches back to yourself for an emailed invite', () => {
    account.activeAccountId.set('owner');
    const switchTo = vi.spyOn(account, 'switchTo').mockImplementation(() => undefined);
    expect(run({ token: 't' })).toBeInstanceOf(Promise);
    expect(switchTo).toHaveBeenCalledWith(null);
  });
});
