import type { TreeDataNode } from 'antd';
import { describe, expect, it } from 'vitest';
import { splitCheckedForLinkedMode } from '@/views/system/role/menuCheckUtils';

const SAMPLE_TREE: TreeDataNode[] = [
  {
    key: 1,
    title: '系统管理',
    children: [
      {
        key: 2,
        title: '用户管理',
        children: [
          { key: 3, title: '用户查询' },
          { key: 4, title: '用户删除' },
        ],
      },
      {
        key: 5,
        title: '角色管理',
        children: [
          { key: 6, title: '角色查询' },
          { key: 7, title: '角色删除' },
        ],
      },
    ],
  },
  {
    key: 10,
    title: '基础设施',
    children: [{ key: 11, title: '定时任务' }],
  },
];

describe('splitCheckedForLinkedMode', () => {
  it('moves partially checked parents to halfChecked without escalating unassigned siblings', () => {
    const result = splitCheckedForLinkedMode(SAMPLE_TREE, [1, 2, 3]);
    expect(result.checked).toEqual([3]);
    expect(result.halfChecked.sort((a, b) => a - b)).toEqual([1, 2]);
    expect([...new Set([...result.checked, ...result.halfChecked])].sort((a, b) => a - b)).toEqual([
      1, 2, 3,
    ]);
  });

  it('keeps fully checked subtrees in checked and excludes them from halfChecked', () => {
    const result = splitCheckedForLinkedMode(SAMPLE_TREE, [1, 2, 3, 4]);
    expect(result.checked.sort((a, b) => a - b)).toEqual([2, 3, 4]);
    expect(result.halfChecked).toEqual([1]);
  });

  it('marks root fully checked when every descendant is checked', () => {
    const result = splitCheckedForLinkedMode(SAMPLE_TREE, [10, 11]);
    expect(result.checked.sort((a, b) => a - b)).toEqual([10, 11]);
    expect(result.halfChecked).toEqual([]);
  });

  it('drops orphan checked parent with zero checked descendants so children are not escalated', () => {
    const result = splitCheckedForLinkedMode(SAMPLE_TREE, [1, 10]);
    expect(result.checked).toEqual([]);
    expect(result.halfChecked).toEqual([]);
  });

  it('handles empty inputs cleanly', () => {
    expect(splitCheckedForLinkedMode([], [1, 2])).toEqual({ checked: [], halfChecked: [] });
    expect(splitCheckedForLinkedMode(SAMPLE_TREE, [])).toEqual({ checked: [], halfChecked: [] });
  });
});
