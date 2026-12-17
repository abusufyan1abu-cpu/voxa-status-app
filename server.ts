import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import express from 'express';
import { createServer as createViteServer } from 'vite';

const PORT = Number(process.env.PORT || 3000);
const WORKSPACE_ROOT = path.resolve(process.cwd());
const SH_CONNECT_ROOT = path.resolve(WORKSPACE_ROOT, 'SH-Connect');

interface TreeEntry {
  name: string;
  relativePath: string;
  type: 'file' | 'directory';
  sizeBytes?: number;
  children?: TreeEntry[];
}

function walkProjectTree(dir: string): TreeEntry[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  entries.sort((a, b) => {
    if (a.isDirectory() && !b.isDirectory()) return -1;
    if (!a.isDirectory() && b.isDirectory()) return 1;
    return a.name.localeCompare(b.name);
  });

  const result: TreeEntry[] = [];
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') {
      continue;
    }
    const fullPath = path.join(dir, entry.name);
    const relPath = path.relative(SH_CONNECT_ROOT, fullPath).replace(/\\/g, '/');
    if (entry.isDirectory()) {
      result.push({
        name: entry.name,
        relativePath: relPath,
        type: 'directory',
        children: walkProjectTree(fullPath),
      });
    } else {
      const stat = fs.statSync(fullPath);
      result.push({
        name: entry.name,
        relativePath: relPath,
        type: 'file',
        sizeBytes: stat.size,
      });
    }
  }
  return result;
}

async function startServer() {
  const app = express();

  app.get('/api/project-tree', (_req, res) => {
    res.json({
      rootName: 'SH-Connect',
      tree: walkProjectTree(SH_CONNECT_ROOT),
    });
  });

  app.get('/api/project-file', (req, res) => {
    const requested = typeof req.query.path === 'string' ? req.query.path : '';
    if (!requested) {
      res.status(400).json({ error: 'Query parameter path is required.' });
      return;
    }

    const resolved = path.resolve(SH_CONNECT_ROOT, requested);
    if (!resolved.startsWith(SH_CONNECT_ROOT + path.sep)) {
      res.status(403).json({ error: 'Access denied outside SH-Connect root.' });
      return;
    }

    if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }

    const ext = path.extname(resolved).toLowerCase();
    if (['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
      res.json({
        path: requested,
        isBinary: true,
        content: `[Binary image asset: ${path.basename(resolved)}, ${fs.statSync(resolved).size} bytes]`,
      });
      return;
    }

    const content = fs.readFileSync(resolved, 'utf8');
    res.json({ path: requested, isBinary: false, content });
  });

  app.get('/api/export-archive', (_req, res) => {
    if (!fs.existsSync(SH_CONNECT_ROOT)) {
      res.status(404).json({ error: 'SH-Connect directory not found.' });
      return;
    }

    res.setHeader('Content-Type', 'application/gzip');
    res.setHeader('Content-Disposition', 'attachment; filename="SH-Connect.tar.gz"');

    const tar = spawn(
      'tar',
      ['-czf', '-', '--exclude=node_modules', '--exclude=dist', 'SH-Connect'],
      { cwd: WORKSPACE_ROOT }
    );

    tar.stdout.pipe(res);
    tar.stderr.on('data', (chunk) => {
      console.error('Archive error:', chunk.toString());
    });
    tar.on('error', () => {
      if (!res.headersSent) {
        res.status(500).json({ error: 'Failed to create archive.' });
      }
    });
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(WORKSPACE_ROOT, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SH Connect Engineering Workspace running on port ${PORT}`);
  });
}

startServer();
