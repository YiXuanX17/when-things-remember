/**
 * Content for the Memory Wheel.
 *
 * Exactly five sections, one per interactive kitchen object. The original
 * internal ids are retained where possible; only the display labels and
 * object mappings changed in v2.12. Descriptions remain untouched except
 * for the Notebook-only text update in PRD 3.1.
 */

export interface StoryContent {
  heading: string;
  lead: string;
  emphasis: string;
  emphasisLabel: string;
  paragraphs: string[];
  reference: string;
}

export interface MemoryFragment {
  id: string;
  title: string;
  description: string;
  /** Optional richer content used by the existing Story Panel. */
  story?: StoryContent;
  /** Marks sections that still hold placeholder copy. */
  placeholder?: boolean;
}

export const memoryFragments: MemoryFragment[] = [
  {
    id: 'persona',
    title: '01 NOTEBOOK',
    description:
      '“From now on, I should write down right away. Before I forget.”\n- From Aki’s diary.',
    story: {
      heading: 'Aki',
      lead:
        'Hirano et al. (2025) analyzed 13 diaries kept by Aki, a woman living alone with Alzheimer, to explore how she used daily writing to document her life, support her memory, and maintain her sense of self. Across all 13 diaries, the most frequently occurring term was:',
      emphasis: '1,145',
      emphasisLabel: '"Jibun", 自分, Self / Myself',
      paragraphs: [
        'As her memory declined, Aki became increasingly aware of her difficulty recalling recent events. Through keeping a diary, organizing her thoughts, and maintaining a daily routine, she attempted to preserve her dignity, independence, and sense of self.',
        'Aki frequently recorded the current time, date, and daily activities in an effort to orient herself — confirming where she was, what time it was, and what had happened that day. In one diary entry, she wrote: "From now on, I should write down right away. Before I forget."',
        'For people living with Alzheimer, as the ability to retain and retrieve memories gradually declines, notes serve as an external memory aid, keeping information accessible even when it becomes difficult to recall independently. Although writing cannot stop the progression of Alzheimer or restore lost memories, it can support everyday orientation, independence, and a sense of continuity in one\'s life.',
      ],
      reference:
        'Hirano, S., Zhou, L., Ouchi, M., & Suwa, S. (2025). Daily life experiences of an older woman with Alzheimer\'s disease residing alone as recorded in her diaries. Journal of Alzheimer\'s Disease Reports, 9, Article 25424823251396055. https://doi.org/10.1177/25424823251396055',
    },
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
