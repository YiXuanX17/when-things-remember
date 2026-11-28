/**
 * Content for the Memory Wheel.
 *
 * Exactly five sections, one per interactive kitchen object. The original
 * internal ids are retained where possible; only the display labels and
 * object mappings changed in v2.12. Descriptions remain untouched.
 */

export interface MemoryFragment {
  id: string;
  title: string;
  description: string;
  /** Marks sections that still hold placeholder copy. */
  placeholder?: boolean;
}

export const memoryFragments: MemoryFragment[] = [
  {
    id: 'persona',
    title: '01 NOTEBOOK',
    description:
      'An older woman in Hong Kong, loosening from places, languages, rituals.',
  },
  {
    id: 'kettle',
    title: '02 KETTLE',
    description:
      'Bubbles and tremors merge with train wheels; kitchen and carriage blur.',
  },
  {
    id: 'fragment-03',
    title: '03 PLATE',
    description: 'A memory fragment to be added.',
    placeholder: true,
  },
  {
    id: 'fragment-04',
    title: '04 PAN',
    description: 'A memory fragment to be added.',
    placeholder: true,
  },
  {
    id: 'fragment-05',
    title: '05 MOBILE PHONE',
    description: 'A memory fragment to be added.',
    placeholder: true,
  },
];

export const fragmentCount = memoryFragments.length;
