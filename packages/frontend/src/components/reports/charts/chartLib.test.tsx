import { describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  XAxis,
  YAxis,
  ZAxis,
} from './chartLib';

interface Point {
  x: number;
  y: number;
  z: number;
  id: string;
}

const lineData = [
  { name: 'Jan', value: 10 },
  { name: 'Feb', value: 25 },
  { name: 'Mar', value: 15 },
];

const scatterData: Point[] = [
  { x: 10, y: 20, z: 100, id: 'project-a' },
  { x: 50, y: 60, z: 300, id: 'project-b' },
  { x: 90, y: 30, z: 200, id: 'project-c' },
];

describe('chartLib (Recharts wrapper boundary)', () => {
  describe('jsdom smoke tests', () => {
    it('renders SVG nodes for a line chart inside ResponsiveContainer', () => {
      const { container } = render(
        <ResponsiveContainer width="100%" height={300}>
          <LineChart data={lineData}>
            <CartesianGrid />
            <XAxis dataKey="name" />
            <YAxis />
            <Line dataKey="value" isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>,
      );

      expect(container.querySelector('svg.recharts-surface')).toBeInTheDocument();
      expect(container.querySelector('.recharts-line')).toBeInTheDocument();
      expect(container.querySelector('.recharts-line-curve')).toBeInTheDocument();
      expect(container.querySelectorAll('.recharts-xAxis .recharts-cartesian-axis-tick').length).toBe(
        lineData.length,
      );
    });

    it('renders SVG nodes for a scatter chart inside ResponsiveContainer', () => {
      const { container } = render(
        <ResponsiveContainer width="100%" height={300}>
          <ScatterChart>
            <XAxis dataKey="x" type="number" />
            <YAxis dataKey="y" type="number" />
            <ZAxis dataKey="z" range={[60, 400]} />
            <Scatter data={scatterData} isAnimationActive={false} />
          </ScatterChart>
        </ResponsiveContainer>,
      );

      expect(container.querySelector('svg.recharts-surface')).toBeInTheDocument();
      expect(container.querySelector('.recharts-scatter')).toBeInTheDocument();
      expect(container.querySelectorAll('.recharts-scatter-symbol').length).toBe(scatterData.length);
    });

    it('enables the accessibility layer by default (role=application, focusable)', () => {
      const { container } = render(
        <ResponsiveContainer width="100%" height={300}>
          <LineChart data={lineData}>
            <Line dataKey="value" isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>,
      );

      const surface = container.querySelector('svg.recharts-surface');
      expect(surface).toHaveAttribute('role', 'application');
      expect(surface).toHaveAttribute('tabindex', '0');
    });
  });

  describe('scatter point click (RR-6 click-to-navigate)', () => {
    it('passes the clicked datum to the Scatter onClick handler', async () => {
      const user = userEvent.setup();
      const onClick = vi.fn();
      const { container } = render(
        <ResponsiveContainer width="100%" height={300}>
          <ScatterChart>
            <XAxis dataKey="x" type="number" />
            <YAxis dataKey="y" type="number" />
            <ZAxis dataKey="z" range={[60, 400]} />
            <Scatter data={scatterData} isAnimationActive={false} onClick={onClick} />
          </ScatterChart>
        </ResponsiveContainer>,
      );

      const symbols = container.querySelectorAll('.recharts-scatter-symbol');
      expect(symbols.length).toBe(scatterData.length);

      // The Recharts click target is the symbol's wrapping <g>/<path>; click the second point.
      await user.click(symbols[1] as Element);

      expect(onClick).toHaveBeenCalledTimes(1);
      const datum = onClick.mock.calls[0][0] as { payload: Point };
      expect(datum.payload).toMatchObject(scatterData[1]);
    });
  });

  describe('import boundary', () => {
    const srcRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
    const thisFile = fileURLToPath(import.meta.url);

    const listSourceFiles = (dir: string): string[] =>
      readdirSync(dir).flatMap((entry) => {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) return listSourceFiles(full);
        return /\.(ts|tsx|js|jsx)$/.test(entry) ? [full] : [];
      });

    it('only chartLib.ts imports "recharts"', () => {
      // Matches static imports/exports, dynamic import() and require() of the bare specifier
      // (including subpaths such as 'recharts/types/...').
      const importsRecharts =
        /(?:from\s*|import\s*\(\s*|import\s+|require\s*\(\s*)['"]recharts(?:\/[^'"]*)?['"]/;

      const offenders = listSourceFiles(srcRoot)
        // This file necessarily contains the pattern above, so skip it.
        .filter((file) => file !== thisFile)
        .filter((file) => importsRecharts.test(readFileSync(file, 'utf8')))
        .map((file) => relative(srcRoot, file).split(sep).join('/'));

      expect(offenders).toEqual(['components/reports/charts/chartLib.ts']);
    });
  });
});
