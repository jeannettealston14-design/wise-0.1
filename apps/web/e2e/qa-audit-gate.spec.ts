import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test.describe('WISE QA Audit Gate (Score >= 90/100, 0 [P0])', () => {
  test('P0: Dark-First & Light OKLCH contrast, 0 overflow (375x812 / 1366x768), Appearance Studio & reduced-motion', async ({
    page,
    request,
  }, testInfo) => {
    const isMobile = testInfo.project.name === 'mobile';
    await page.setViewportSize(isMobile ? { width: 375, height: 812 } : { width: 1366, height: 768 });

    const consoleErrors: string[] = [];
    const failedResponses: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('response', (resp) => {
      if (resp.status() >= 400) failedResponses.push(`${resp.status()} ${resp.url()}`);
    });

    const apiBase = process.env.E2E_API_URL || 'http://127.0.0.1:8000/api/v1';
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const email = `wise-qa-${suffix}@lycee.cm`;
    const password = 'Password2026!';

    const regRes = await request.post(`${apiBase}/auth/register`, {
      data: {
        email,
        password,
        display_name: 'Élève QA v3',
        platform_role: 'learner',
        country_code: 'CM',
        age_band: 'adult',
      },
    });
    expect(regRes.status()).toBe(201);
    const regJson = (await regRes.json()) as { dev_verification_token?: string };
    if (regJson.dev_verification_token) {
      const verRes = await request.post(`${apiBase}/auth/verify-email`, {
        data: { email, token: regJson.dev_verification_token },
      });
      expect(verRes.status()).toBe(200);
    }

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Default theme on real browser load is Dark-First
    await expect
      .poll(() => page.evaluate(() => document.documentElement.dataset.theme))
      .toBe('dark');

    const authOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(authOverflow).toBe(false);

    const authAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(authAxe.violations).toEqual([]);

    await page.getByLabel(/Adresse e-mail/i).fill(email);
    await page.getByLabel(/Mot de passe/i).fill(password);
    await page.getByRole('button', { name: /Se connecter/i }).click();
    await expect(page.getByText(/Bonjour Élève QA v3/i)).toBeVisible();

    const dashOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(dashOverflow).toBe(false);

    const dashAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(dashAxe.violations).toEqual([]);

    // Open Appearance & Profile via link or Ctrl+K
    await page.keyboard.press('Control+k');
    await page.getByRole('button', { name: /Apparence & Profil WISE/i }).click();
    await expect(page.getByText(/Ce que WISE sait de toi/i)).toBeVisible();

    // Test Light mode + Amber accent + Crisp corners
    await page.getByRole('button', { name: /Clair académique/i }).click();
    await page.getByRole('button', { name: 'Ambre' }).click();
    await page.getByRole('button', { name: /Crisp \(8px\)/i }).click();
    await page.getByRole('button', { name: /Appliquer/i }).click();

    await expect
      .poll(() =>
        page.evaluate(() => ({
          theme: document.documentElement.dataset.theme,
          accent: document.documentElement.dataset.accent,
          style: document.documentElement.dataset.uiStyle,
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }))
      )
      .toMatchObject({
        theme: 'light',
        accent: 'amber',
        style: 'crisp',
      });

    const appOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(appOverflow).toBe(false);

    const lightAppAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(lightAppAxe.violations).toEqual([]);

    // Switch back to Dark-First under reduced-motion and verify focus/a11y
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.getByRole('button', { name: /Sombre \(Dark-First\)/i }).click();
    await page.getByRole('button', { name: 'Océan' }).click();
    await page.getByRole('button', { name: /Rounded \(24px\)/i }).click();
    await page.getByRole('button', { name: /Appliquer/i }).click();

    const darkAppAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(darkAppAxe.violations).toEqual([]);

    // Verify Tutor live log + quick chips accessibility
    await page.keyboard.press('Control+k');
    await page.getByRole('button', { name: /Tuteur IA & Tableau Live/i }).click();
    await expect(page.locator('[role="log"][aria-live="polite"][aria-atomic="false"]')).toBeVisible();
    await expect(page.getByRole('button', { name: /Résumer les points clés/i })).toBeVisible();
    const tutorMicroAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(tutorMicroAxe.violations).toEqual([]);

    // Verify Mastery FSRS-6 cards + keyboard flip/review + zero 404
    await page.keyboard.press('Control+k');
    await page.getByRole('button', { name: /Maîtrise, Erreurs & Planning 7j/i }).click();
    await expect(page.getByText(/Cartes FSRS-6/i)).toBeVisible();
    await page.getByRole('button', { name: /3\. Bien/i }).click();
    await expect(page.getByText(/Cartes FSRS-6 \(2 \/ 3\)/i)).toBeVisible();
    const masteryAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(masteryAxe.violations).toEqual([]);

    expect(consoleErrors).toEqual([]);
    expect(failedResponses).toEqual([]);
  });
});
