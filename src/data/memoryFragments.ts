/**
 * Content for the Memory Wheel.
 *
 * Exactly five sections, one per interactive kitchen object. The original
 * internal ids are retained where possible; only the display labels and
 * object mappings changed in v2.12. The Notebook entry is the reference
 * implementation for the quote/attribution format and the rich Story Panel.
 */

export interface StoryContent {
  heading: string;
  /** Optional opening statement; shown bold and larger only when flagged. */
  lead?: string;
  leadEmphasis?: boolean;
  /** Optional large numeric emphasis, used by the Notebook panel. */
  emphasis?: string;
  emphasisLabel?: string;
  paragraphs: string[];
  reference: string;
  /** Optional clickable trailing URL; rendered only for entries that set it. */
  referenceLink?: { prefix: string; href: string; label: string };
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
     emphasis: '「自分」, 1, 145 times',
      emphasisLabel: '("Jibun", I / Self)',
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
      '“Huh? ...What?...Who are you? ...I’m about to miss my train... And who are you again? Son? No...My son isn’t as old as you.”\n- Wang.',
    story: {
      heading: 'Wang',
      paragraphs: [
        'Wang was born in Hunan, China. Following the founding of the People’s Republic of China, she moved with her husband to a forest region in the Northeast, where she took part in the development and construction of a local forestry site. She and her husband established a family there and raised five children. Her life spanned a period of profound transformation in Chinese society and family structure. In her later years, she began to show signs of cognitive decline, and around the age of 70, she developed Alzheimer. According to her family, she eventually found it difficult to recognize the people around her. As the disease progressed, she lost the ability to manage her daily life independently or communicate with others. In the final years of her life, she would sometimes fall to the ground as a result of her unusual movements—for in her mind, she still felt like the young woman she had been when she first arrived in the Northeast; yet, her aged body was no longer capable of the actions of her youth. She passed away in a nursing home at the age of 94.',
      ],
      reference:
        'Xiao, Y. (2026). Wang (王奶奶): Personal family history and reconstructed case narrative. Unpublished archival documentation.',
    },
  },
  {
    id: 'fragment-03',
    title: '03 PLATE',
    description:
      '“Things that happened to me when I was young stand so vividly in my memory ... what happened yesterday, I wouldn’t have the faintest idea.”\n- An older woman, recalled by Dorthe Berntsen.',
    story: {
      heading: 'An Older Woman',
      lead: 'Some memories remain close, even when yesterday begins to fade.',
      leadEmphasis: true,
      paragraphs: [
        'During an activity for people living with dementia, Dorthe Berntsen met an older woman who had been diagnosed with Alzheimer\'s disease. They sat together at a traditional Danish coffee table inside a museum room furnished like a 1950s apartment — a setting reminiscent of the woman\'s young adulthood.',
        'Looking around, the woman reflected on something she found strange: memories from her youth remained remarkably vivid, yet she could hardly recall what had happened the day before.',
        'Her experience reveals an uneven relationship with time. The past was not necessarily distant or inaccessible to her. Certain memories from decades earlier could still be revisited, while recent experiences seemed much harder to hold onto. Her memories had not simply disappeared; different parts of her life remained accessible in different ways.',
        'Research into autobiographical memory suggests that people with Alzheimer\'s disease may retain relatively greater access to memories from late childhood and early adulthood, although this pattern varies and is not universal. These earlier memories can carry more than details of past events: they are also connected to the relationships, experiences and identities through which a person came to understand themselves.',
      ],
      reference:
        'Berntsen, D. (2023, April 24). Earlier memories are relatively spared in dementia. Why? Psyche. https://psyche.co/ideas/earlier-memories-are-relatively-spared-in-dementia-why',
    },
  },
  {
    id: 'fragment-04',
    title: '04 PAN',
    description:
      '“Where are those pots and pans I bought? I can\'t even cook for myself now.”\n\n- A woman with dementia from Taiwan',
    story: {
      heading: 'Participant 01',
      paragraphs: [
        'Participant 01 is a 79-year-old woman living in Taiwan who has been diagnosed with moderate vascular dementia. During a home visit, she spoke about the various activities of daily living that have become increasingly difficult for her.',
        'Reflecting on her inability to cook, she asked, "What about all the pots and pans I bought? I can’t even cook for myself anymore."',
        'Her words convey more than just frustration with household chores; they reveal a deep sense of distress over the loss of an ability she once took pride in. For her, the kitchen has become a space where she can no longer take independent living for granted. Elsewhere in the interview, she described herself as "a burden to everyone," illustrating how the challenges of daily life also affect her perception of her own self-worth.',
        'Independence is often sustained through seemingly trivial, everyday actions—preparing a meal, washing a pot, or completing a task without needing to ask for help. When these familiar activities become difficult, what is lost is not merely a practical skill, but a sense of control over one’s own daily life.',
      ],
      reference:
        'Yeh, T.-P., Chen, H.-C., & Ma, W.-F. (2021). A qualitative exploration of the needs of community-dwelling patients living with moderate dementia. International Journal of Environmental Research and Public Health, 18(17), 8901. https://doi.org/10.3390/ijerph18178901',
    },
  },
  {
    id: 'fragment-05',
    title: '05 MOBILE PHONE',
    description:
      '“A sound that won\'t necessarily mean anything.”\n- Nancy',
    story: {
      heading: 'Nancy',
      paragraphs: [
        'The daily challenges Nancy describes are shared by many people living with dementia.',
        'She explains how she modifies the reminder functions on her mobile phone to assist with her daily routine. Instead of using standard alarm tones, she records her own voice to create prompts. When it is time to leave the house, her phone reminds her to get ready and checks that she has all her essentials—her phone, wallet, and keys.',
        'For Nancy, conventional alarm sounds are often insufficient. A simple "beep" might signal that "something" is about to happen, but it fails to convey exactly "what" needs to be done. By replacing generic alerts with her own recorded voice, she makes these reminders more personal, familiar, and meaningful.',
        'Interestingly, Nancy does not merely rely on technology to compensate for memory difficulties; she actively adjusts the technology’s functions to better suit her specific needs. Rather than being a rigid system she must adapt to, her mobile phone becomes a tool that can be customized to her individual requirements.',
      ],
      reference:
        'Notley, N., Worthy, P., Peters, M. E., Shaw, J., Nelson, A., Frost, D., Taylor, E., Taylor, D., Wiles, J., & Liddle, J. (2025). Engaging with technology: A qualitative exploration of the technological experiences of people living with dementia and their care partners—to inform knowledge, practice, and technology design. International Review of Psychiatry. https://doi.org/10.1080/09540261.2025.2533898',
      referenceLink: {
        prefix:
          'Notley, N., Worthy, P., Peters, M. E., Shaw, J., Nelson, A., Frost, D., Taylor, E., Taylor, D., Wiles, J., & Liddle, J. (2025). Engaging with technology: A qualitative exploration of the technological experiences of people living with dementia and their care partners—to inform knowledge, practice, and technology design. International Review of Psychiatry. ',
        href: 'https://doi.org/10.1080/09540261.2025.2533898',
        label: 'https://doi.org/10.1080/09540261.2025.2533898',
      },
    },
  },
];

export const fragmentCount = memoryFragments.length;
