import { describe, expect, it } from 'vitest';
import { mangaDescription, ratingStars } from './description.js';

describe('ToonLivre description', () => {
  it('draws upstream rating stars', () => {
    expect(ratingStars(10)).toBe('★★★★★');
    expect(ratingStars(9.6)).toBe('★★★★★');
    expect(ratingStars(9.5)).toBe('★★★★✬');
    expect(ratingStars(8)).toBe('★★★★☆');
    expect(ratingStars(1)).toBe('✬☆☆☆☆');
    expect(ratingStars(0)).toBe('☆☆☆☆☆');
    expect(ratingStars(3.5, 5)).toBe('★★★✬☆');
  });

  it('builds the rating, facts, synopsis and alternative titles in upstream order', () => {
    expect(
      mangaDescription({
        rating: 4.5,
        voteCount: 3,
        type: 'Manga',
        releaseYear: 2020,
        description: '  Synopsis  ',
        alternativeTitles: ['One', 'Two'],
      }),
    ).toBe('★★★★✬ 4.5 (3)\nManga · 2020\n\n---\n\nSynopsis\n\nTítulo alternativo:\n- One\n- Two');
    expect(mangaDescription({ rating: 4, type: ' ', releaseYear: '2021', alternativeTitles: [] })).toBe('★★★★☆ 4\n2021');
  });

  it('omits a rating without votes and returns nothing without content', () => {
    expect(mangaDescription({ rating: 5, voteCount: 0, description: 'Synopsis', alternativeTitles: [] })).toBe('Synopsis');
    expect(mangaDescription({ rating: 5, voteCount: 0, type: 'Webtoon', description: 'Synopsis', alternativeTitles: [] })).toBe(
      'Webtoon\n\n---\n\nSynopsis',
    );
    expect(mangaDescription({ rating: null, voteCount: null, description: ' ', alternativeTitles: [] })).toBeUndefined();
  });
});
