import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test.describe('WISE v2.2 Convergence — Full-Stack E2E & WCAG 2.1 AA', () => {
  test('auth, dashboard, Ctrl+K palette, FloatingWindow Tableau Live, Concours/APC & a11y', async ({
    page,
    request,
    browserName,
  }, testInfo) => {
    void browserName;
    const consoleErrors: string[] = [];
    const failedResponses: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('response', (resp) => {
      if (resp.status() >= 400) failedResponses.push(`${resp.status()} ${resp.url()}`);
    });

    const apiBase = process.env.E2E_API_URL || 'http://localhost:8000/api/v1';
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const email = `e2e-${suffix}@lycee.cm`;
    const password = 'Password2026!';

    const regRes = await request.post(`${apiBase}/auth/register`, {
      data: {
        email,
        password,
        display_name: 'Élève E2E',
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
    const authAxe = await new AxeBuilder({ page }).analyze();
    expect(authAxe.violations).toEqual([]);

    await page.getByLabel(/Adresse e-mail/i).fill(email);
    await page.getByLabel(/Mot de passe/i).fill(password);
    await page.getByRole('button', { name: /Se connecter/i }).click();

    await expect(page.getByText(/Bonjour Élève E2E/i)).toBeVisible();
    const dashAxe = await new AxeBuilder({ page }).analyze();
    expect(dashAxe.violations).toEqual([]);

    // Ctrl+K Command Palette opens & navigates to Tuteur IA
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog', { name: /Palette de commandes rapides/i })).toBeVisible();
    await page.getByRole('button', { name: /Tuteur IA & Tableau Live/i }).click();

    // Open Tableau Live FloatingWindow
    await page.getByRole('button', { name: /Tableau Live/i }).click();
    const wbDialog = page.getByRole('dialog', { name: /Tableau & Schémas Live/i });
    await expect(wbDialog).toBeVisible();

    const isMobile = testInfo.project.name === 'mobile';
    if (isMobile) {
      await expect(wbDialog).toHaveAttribute('data-mobile-fullscreen', 'true');
    } else {
      await expect(wbDialog).toHaveAttribute('data-mobile-fullscreen', 'false');
      expect(await wbDialog.locator('.fw-resizer').count()).toBe(8);
    }

    await page.getByRole('button', { name: /Zoomer sur le schéma/i }).click();
    await expect(page.getByTestId('board-zoom-badge')).toHaveText('130%');

    const tutorAxe = await new AxeBuilder({ page }).analyze();
    expect(tutorAxe.violations).toEqual([]);

    await page.keyboard.press('Escape');
    await expect(wbDialog).toBeHidden();

    // Navigate to Assessments via Ctrl+K palette -> verify Concours + APC 4-criteria rubric
    await page.keyboard.press('Control+k');
    await page.getByRole('button', { name: /Évaluations, Concours & APC/i }).click();
    await expect(page.getByText(/Barème \+1 \/ -0,25 \/ 0/i)).toBeVisible();
    await expect(page.getByText(/Grille officielle APC/i)).toBeVisible();
    const evalAxe = await new AxeBuilder({ page }).analyze();
    expect(evalAxe.violations).toEqual([]);

    expect(consoleErrors).toEqual([]);
    expect(failedResponses).toEqual([]);
  });
});
