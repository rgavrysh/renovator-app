/**
 * Single re-export boundary for the charting library (decision D1: Recharts).
 *
 * This is the ONLY file in the repo allowed to import `recharts` by name.
 * Every chart component must import from here instead, so replacing the
 * library later is a one-file change. `chartLib.test.tsx` enforces the rule.
 *
 * Only the primitives the report panels need are re-exported; add to this list
 * when a panel needs something new rather than importing `recharts` directly.
 *
 * Note: Recharts v3 enables `accessibilityLayer` by default (role="application",
 * tabIndex=0, ArrowLeft/ArrowRight keyboard navigation), so panels get keyboard
 * support without extra props.
 */
export {
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
  useActiveTooltipDataPoints,
} from 'recharts';
