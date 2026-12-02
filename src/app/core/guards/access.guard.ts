import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AccountService } from '../services/account.service';

/**
 * Access and API keys are managed only by the account's owner, so their pages are closed while
 * acting as another account. An emailed invite (`?token=`) is addressed to the signed-in person: switch back to them,
 * which reloads the page to accept it.
 */
export const accessGuard: CanActivateFn = (route) => {
  const account = inject(AccountService);
  if (!account.activeAccount()) return true;
  if (!route.queryParamMap.get('token')) return inject(Router).createUrlTree(['/dashboard']);
  account.switchTo(null);
  // Stay pending until the reload, so a cancelled navigation can't rewrite the URL and lose the token.
  return new Promise<boolean>(() => undefined);
};
