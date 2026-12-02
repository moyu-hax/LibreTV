import { describe, expect, it } from 'vitest';
import { baiduTeleplayToItem, doubanWeeklyToItem, isHotListId } from './douban-weekly';

describe('isHotListId', () => {
  it('白名单校验', () => {
    expect(isHotListId('douban_movie_weekly')).toBe(true);
    expect(isHotListId('baidu_teleplay')).toBe(true);
    expect(isHotListId('maoyan')).toBe(false);
    expect(isHotListId('')).toBe(false);
  });
});

describe('doubanWeeklyToItem', () => {
  it('读取移动端周榜的评分与封面，保留源站的图片分域', () => {
    const item = doubanWeeklyToItem(
      {
        id: 36808876,
        title: '奥德赛',
        rating: { value: 8.6 },
        cover_url: 'https://img9.doubanio.com/view/photo/p1.jpg',
      },
      false
    );
    expect(item).toEqual({
      id: '36808876',
      title: '奥德赛',
      cover: 'https://img9.doubanio.com/view/photo/p1.jpg',
      rating: '8.6',
      isTv: false,
    });
  });

  it('无评分或 0 分不输出 rating', () => {
    const item = doubanWeeklyToItem({ id: 2, title: 'y', cover_url: 'c', rating: null }, true);
    expect(item).toMatchObject({ isTv: true, rating: undefined });
    const zero = doubanWeeklyToItem({ id: 1, title: 'x', cover_url: 'c', rating: { value: 0 } }, true);
    expect(zero).toMatchObject({ cover: 'c', isTv: true });
    expect(zero?.rating).toBeUndefined();
  });

  it('缺 id、标题或封面的脏数据丢弃', () => {
    expect(doubanWeeklyToItem({ title: 'x', cover_url: 'c' }, false)).toBeUndefined();
    expect(doubanWeeklyToItem({ id: 1, cover_url: 'c' }, false)).toBeUndefined();
    expect(doubanWeeklyToItem({ id: 1, title: 'x' }, false)).toBeUndefined();
  });
});

describe('baiduTeleplayToItem', () => {
  it('用序号生成 id，不输出 rating', () => {
    expect(baiduTeleplayToItem({ title: '某剧', cover: 'https://img.example/1.jpg' }, 3)).toEqual({
      id: 'baidu_3',
      title: '某剧',
      cover: 'https://img.example/1.jpg',
      isTv: true,
    });
  });

  it('无海报条目丢弃', () => {
    expect(baiduTeleplayToItem({ title: '某剧', cover: null }, 0)).toBeUndefined();
  });
});
