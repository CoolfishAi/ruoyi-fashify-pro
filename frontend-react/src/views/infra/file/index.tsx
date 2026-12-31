import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileTextOutlined, UploadOutlined } from '@ant-design/icons';
import {
  Button,
  Card,
  Image,
  Input,
  Pagination,
  Popconfirm,
  Radio,
  Segmented,
  Spin,
  Table,
  Upload,
  type TableColumnsType,
  type UploadProps,
} from 'antd';
import {
  deleteAdminApiInfraFileDelete,
  getAdminApiInfraFileFolders,
  getAdminApiInfraFilePage,
  unwrapApi,
} from '@/api';
import type { GetAdminApiInfraFilePage200DataListItem } from '@/api/generated/model/getAdminApiInfraFilePage200DataListItem';
import { usePermissionStore } from '@/store/permission';
import { getFeedback } from '@/utils/feedback';
import { formatDateTime, formatFileSize } from '@/utils/format';
import { uploadMultipart } from '@/utils/request';

type FileRow = GetAdminApiInfraFilePage200DataListItem;

const DEFAULT_FOLDERS = ['default', 'avatar', 'document', 'image'];

export default function InfraFilePage() {
  usePermissionStore((state) => state.permissions);
  usePermissionStore((state) => state.roles);
  const hasPermission = usePermissionStore((state) => state.hasPermission);
  const canCreate = hasPermission('infra:file:create');
  const canDelete = hasPermission('infra:file:delete');

  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [folders, setFolders] = useState<string[]>(DEFAULT_FOLDERS);
  const [folder, setFolder] = useState<string>('all');
  const [nameInput, setNameInput] = useState<string>('');
  const [appliedName, setAppliedName] = useState<string>('');
  const [pageNo, setPageNo] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(12);
  const [loading, setLoading] = useState<boolean>(false);
  const [uploading, setUploading] = useState<boolean>(false);
  const [list, setList] = useState<FileRow[]>([]);
  const [total, setTotal] = useState<number>(0);

  const requestSeqRef = useRef(0);

  const fetchFiles = useCallback(
    async (targetFolder: string, targetName: string, targetPage: number, targetSize: number) => {
      const seq = ++requestSeqRef.current;
      setLoading(true);
      try {
        const res = await unwrapApi(
          getAdminApiInfraFilePage({
            pageNo: targetPage,
            pageSize: targetSize,
            folder: targetFolder === 'all' ? undefined : targetFolder,
            name: targetName.trim() || undefined,
          })
        );
        if (seq !== requestSeqRef.current) return;
        setList(res.list);
        setTotal(res.total);
      } catch {
        // Request interceptor surfaces error notification.
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    void (async () => {
      try {
        const folderList = await unwrapApi(getAdminApiInfraFileFolders());
        if (folderList.length > 0) {
          setFolders(folderList);
        }
      } catch {
        // Keep default fallback folders.
      }
    })();
    void fetchFiles('all', '', 1, 12);
  }, [fetchFiles]);

  const handleFolderChange = (nextFolder: string) => {
    setFolder(nextFolder);
    setAppliedName(nameInput);
    setPageNo(1);
    void fetchFiles(nextFolder, nameInput, 1, pageSize);
  };

  const handleSearch = () => {
    setAppliedName(nameInput);
    setPageNo(1);
    void fetchFiles(folder, nameInput, 1, pageSize);
  };

  const handlePageChange = (nextPage: number, nextSize: number) => {
    const resolvedPage = nextSize !== pageSize ? 1 : nextPage;
    setPageNo(resolvedPage);
    setPageSize(nextSize);
    void fetchFiles(folder, appliedName, resolvedPage, nextSize);
  };

  const handleCopyUrl = useCallback(async (url: string) => {
    const full = url.startsWith('http') ? url : `${window.location.origin}${url}`;
    await navigator.clipboard?.writeText(full).catch(() => {});
    getFeedback().message.success('文件链接已复制');
  }, []);

  const handleUpload: UploadProps['customRequest'] = async (options) => {
    const rawFile = options.file;
    if (!(rawFile instanceof File)) {
      options.onError?.(new Error('无效的文件对象'));
      return;
    }
    const targetFolder = folder === 'all' ? 'default' : folder;
    setUploading(true);
    try {
      const uploaded = await uploadMultipart<FileRow>('/infra/file/upload', rawFile, {
        folder: targetFolder,
      });
      getFeedback().message.success('上传成功');
      options.onSuccess?.(uploaded);
      setPageNo(1);
      await fetchFiles(folder, appliedName, 1, pageSize);
    } catch (error) {
      options.onError?.(error instanceof Error ? error : new Error('上传失败'));
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = useCallback(
    async (id: number) => {
      try {
        await unwrapApi(deleteAdminApiInfraFileDelete({ id }));
        getFeedback().message.success('删除成功');
        const nextPage = list.length <= 1 && pageNo > 1 ? pageNo - 1 : pageNo;
        setPageNo(nextPage);
        await fetchFiles(folder, appliedName, nextPage, pageSize);
      } catch {
        // Request interceptor surfaces error notification.
      }
    },
    [appliedName, fetchFiles, folder, list.length, pageNo, pageSize]
  );

  const folderOptions = useMemo(
    () => [
      { label: '全部', value: 'all' },
      ...folders.map((item) => ({ label: item, value: item })),
    ],
    [folders]
  );

  const tableColumns = useMemo<TableColumnsType<FileRow>>(
    () => [
      {
        title: 'ID',
        dataIndex: 'id',
        width: 75,
      },
      {
        title: '文件名',
        dataIndex: 'name',
        width: 240,
        ellipsis: true,
      },
      {
        title: '分组',
        dataIndex: 'folder',
        width: 110,
      },
      {
        title: 'MIME',
        dataIndex: 'mimeType',
        width: 160,
        ellipsis: true,
      },
      {
        title: '大小',
        dataIndex: 'size',
        width: 100,
        render: (val: number) => formatFileSize(val),
      },
      {
        title: '驱动',
        dataIndex: 'storage',
        width: 85,
      },
      {
        title: '上传时间',
        dataIndex: 'createTime',
        width: 170,
        render: (val: string) => formatDateTime(val),
      },
      {
        title: '操作',
        key: 'action',
        width: 150,
        fixed: 'right',
        render: (_, row) => (
          <div className="flex items-center gap-1">
            <Button
              type="link"
              size="small"
              onClick={() => void handleCopyUrl(row.url)}
            >
              复制链接
            </Button>
            {canDelete && (
              <Popconfirm
                title="确认删除该文件？"
                onConfirm={() => void handleDelete(row.id)}
              >
                <Button type="link" size="small" danger>
                  删除
                </Button>
              </Popconfirm>
            )}
          </div>
        ),
      },
    ],
    [canDelete, handleCopyUrl, handleDelete]
  );

  return (
    <Card variant="borderless" className="shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex flex-wrap items-center gap-2">
          <Radio.Group
            size="small"
            optionType="button"
            buttonStyle="solid"
            value={folder}
            options={folderOptions}
            onChange={(e) => handleFolderChange(String(e.target.value))}
          />
          <Input
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            placeholder="搜索文件名"
            allowClear
            style={{ width: 190 }}
            onPressEnter={handleSearch}
          />
          <Button type="primary" onClick={handleSearch}>
            查询
          </Button>
        </div>

        <div className="flex items-center gap-2">
          <Segmented<'grid' | 'table'>
            size="small"
            value={viewMode}
            onChange={setViewMode}
            options={[
              { label: '网格', value: 'grid' },
              { label: '列表', value: 'table' },
            ]}
          />
          {canCreate && (
            <Upload showUploadList={false} customRequest={handleUpload}>
              <Button type="primary" icon={<UploadOutlined />} loading={uploading}>
                上传文件
              </Button>
            </Upload>
          )}
        </div>
      </div>

      {viewMode === 'grid' ? (
        <Spin spinning={loading}>
          <Image.PreviewGroup>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-4 min-h-[240px]">
              {list.map((item) => (
                <div
                  key={item.id}
                  className="border border-solid border-slate-200 dark:border-slate-800 rounded-lg p-3 flex flex-col justify-between hover:shadow-md transition-shadow"
                >
                  <div className="h-28 bg-slate-100 dark:bg-slate-800 rounded flex items-center justify-center overflow-hidden mb-2">
                    {item.mimeType.startsWith('image/') ? (
                      <Image
                        src={item.url}
                        alt={item.name}
                        style={{ maxHeight: 112, maxWidth: '100%', objectFit: 'contain' }}
                      />
                    ) : (
                      <FileTextOutlined className="text-[36px] text-slate-400" />
                    )}
                  </div>
                  <div className="text-xs font-medium truncate" title={item.name}>
                    {item.name}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {formatFileSize(item.size)} · {item.storage}
                  </div>
                  <div className="flex items-center justify-between mt-2 pt-2 border-t border-solid border-slate-100 dark:border-slate-800">
                    <Button
                      type="link"
                      size="small"
                      className="!px-0"
                      onClick={() => void handleCopyUrl(item.url)}
                    >
                      复制链接
                    </Button>
                    {canDelete && (
                      <Popconfirm
                        title="确认删除该文件？"
                        onConfirm={() => void handleDelete(item.id)}
                      >
                        <Button type="link" size="small" danger className="!px-0">
                          删除
                        </Button>
                      </Popconfirm>
                    )}
                  </div>
                </div>
              ))}
              {!loading && list.length === 0 && (
                <div className="col-span-full flex items-center justify-center text-slate-400 py-14">
                  当前分组暂无文件，可点击右上角上传
                </div>
              )}
            </div>
          </Image.PreviewGroup>
        </Spin>
      ) : (
        <Table<FileRow>
          rowKey="id"
          bordered
          loading={loading}
          dataSource={list}
          columns={tableColumns}
          pagination={false}
          scroll={{ x: 1050 }}
        />
      )}

      <div className="flex justify-end mt-4">
        <Pagination
          current={pageNo}
          pageSize={pageSize}
          total={total}
          pageSizeOptions={[12, 24, 48]}
          showSizeChanger
          showTotal={(t) => `共 ${t} 条`}
          onChange={handlePageChange}
        />
      </div>
    </Card>
  );
}
