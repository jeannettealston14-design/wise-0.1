import fs from 'node:fs';
import path from 'node:path';

const webRoot = path.resolve(process.cwd(), 'apps/web');
const requiredFiles = [
  'package.json',
  'next.config.ts',
  'tsconfig.json',
  'tailwind.config.ts',
  'public/manifest.json',
  'app/layout.tsx',
  'app/page.tsx',
  'lib/api.ts',
  'lib/upload.ts',
  'hooks/useWorkspaceData.ts',
  'components/AppShell.tsx',
  'components/AuthView.tsx',
  'features/TutorWorkspace.tsx',
  'features/LiveVoiceCallModal.tsx',
  'features/LibraryAndViewer.tsx',
  'features/AssessmentsAndMastery.tsx',
  'features/TeacherParentAdmin.tsx',
  'features/study/StudyWorkspace.tsx',
  'features/study/ActiveRecallStudio.tsx',
  'features/study/StudySheetsView.tsx',
  'features/study/CasVerifierPanel.tsx',
  'features/tutor/LiveWhiteboardPanel.tsx',
  'features/tutor/InteractiveStemLab.tsx',
  'features/concours/ExamBankPanel.tsx',
  'tests/app.test.tsx',
];

let ok = true;
for (const rel of requiredFiles) {
  const full = path.join(webRoot, rel);
  if (!fs.existsSync(full)) {
    console.error(`[FAIL] Missing frontend file: ${rel}`);
    ok = false;
  } else {
    const content = fs.readFileSync(full, 'utf8');
    if (content.trim().length < 20) {
      console.error(`[FAIL] Empty/stub frontend file: ${rel}`);
      ok = false;
    } else if (/\bTODO\b|placeholder_only/i.test(content)) {
      console.error(`[FAIL] Unfinished TODO marker in: ${rel}`);
      ok = false;
    } else {
      console.log(`[PASS] ${rel} (${content.length} bytes)`);
    }
  }
}

// Validate JSON files parse cleanly
for (const j of ['package.json', 'tsconfig.json', 'public/manifest.json']) {
  JSON.parse(fs.readFileSync(path.join(webRoot, j), 'utf8'));
  console.log(`[PASS] Valid JSON: ${j}`);
}

process.exit(ok ? 0 : 1);
