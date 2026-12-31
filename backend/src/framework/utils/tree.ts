export interface TreeNode {
  id: number;
  parentId: number;
  children?: this[];
}

export function buildTree<T extends TreeNode>(items: T[], rootParentId = 0): T[] {
  const map = new Map<number, T>();
  const roots: T[] = [];

  for (const item of items) map.set(item.id, { ...item, children: [] });

  for (const node of map.values()) {
    if (node.parentId === rootParentId || !map.has(node.parentId)) {
      roots.push(node);
    } else {
      map.get(node.parentId)!.children!.push(node);
    }
  }
  return roots;
}
