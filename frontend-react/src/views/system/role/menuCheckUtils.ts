import type { TreeDataNode } from 'antd';

type CheckState = 'none' | 'partial' | 'full';

export interface LinkedCheckedResult {
  checked: number[];
  halfChecked: number[];
}

export function splitCheckedForLinkedMode(
  treeData: TreeDataNode[],
  checkedIds: number[]
): LinkedCheckedResult {
  const checkedSet = new Set(checkedIds);
  const checked: number[] = [];
  const halfChecked: number[] = [];

  function visit(node: TreeDataNode): CheckState {
    const id = Number(node.key);
    const children = node.children;

    if (!children || children.length === 0) {
      if (checkedSet.has(id)) {
        checked.push(id);
        return 'full';
      }
      return 'none';
    }

    const childStates = children.map(visit);
    const allFull = childStates.every((state) => state === 'full');
    const anyChecked = childStates.some((state) => state !== 'none');

    if (allFull) {
      checked.push(id);
      return 'full';
    }
    if (anyChecked) {
      halfChecked.push(id);
      return 'partial';
    }
    return 'none';
  }

  for (const root of treeData) {
    visit(root);
  }

  return { checked, halfChecked };
}
