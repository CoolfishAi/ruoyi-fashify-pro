import { useCallback, useEffect, useRef, useState, type FC } from 'react';
import { FileTextOutlined } from '@ant-design/icons';
import { Button, Input, Modal, Select, Spin, Upload, type UploadProps } from 'antd';
import { getAdminApiInfraFileFolders, getAdminApiInfraFilePage, unwrapApi } from '@/api';
import { AuthGuard } from '@/components/AuthGuard';
import { getFeedback } from '@/utils/feedback';
import { formatFileSize } from '@/utils/format';
import { uploadMultipart } from '@/utils/request';

export interface FileSpaceItem {
  id: number;
  name: string;
  url: string;
  mimeType: string;
  size: number;
  folder: string;
}

export interface FileSpaceDialogProps {
  open: boolean;
  defaultFolder?: string;
  onClose: () => void;
  onSelect: (item: FileSpaceItem) => void;
}

const DEFAULT_FOLDERS = ['default', 'avatar', 'document', 'image'];

export const FileSpaceDialog: FC<FileSpaceDialogProps> = ({
  open,
  defaultFolder = 'all',
  onClose,
  onSelect,
}) => {
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [folder, setFolder] = useState(defaultFolder);
  const [name, setName] = useState('');
  const [folders, setFolders] = useState<string[]>(DEFAULT_FOLDERS);
  const [files, setFiles] = useState<FileSpaceItem[]>([]);
  const [selected, setSelected] = useState<FileSpaceItem | null>(null);
  const requestSeqRef = useRef(0);
  const nameRef = useRef(name);

  useEffect(() => {
    nameRef.current = name;
  }, [name]);

  const fetchFiles = useCallback(async (targetFolder: string, targetName: string) => {
    const seq = ++requestSeqRef.current;
    setLoading(true);
    try {
      const [folderList, page] = await Promise.all([
        unwrapApi(getAdminApiInfraFileFolders()),
        unwrapApi(
          getAdminApiInfraFilePage({
            pageNo: 1,
            pageSize: 16,
            folder: targetFolder === 'all' ? undefined : targetFolder,
            name: targetName.trim() || undefined,
          })
        ),
      ]);
      if (seq !== requestSeqRef.current) return;
      setFolders(folderList);
      setFiles(page.list);
    } catch {
      // Request interceptor handles error toast notification.
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setFolder(defaultFolder);
    setSelected(null);
    void fetchFiles(defaultFolder, nameRef.current);
  }, [open, defaultFolder, fetchFiles]);

  const handleFolderChange = (nextFolder: string) => {
    setFolder(nextFolder);
    void fetchFiles(nextFolder, name);
  };

  const handleSearch = () => {
    void fetchFiles(folder, name);
  };

  const handleUpload: UploadProps['customRequest'] = async (options) => {
    const rawFile = options.file;
    if (!(rawFile instanceof File)) {
      options.onError?.(new Error('无效的文件对象'));
      return;
    }
    const targetFolder = folder === 'all' ? 'default' : folder;
    setUploading(true);
    try {
      const uploaded = await uploadMultipart<FileSpaceItem>('/infra/file/upload', rawFile, {
        folder: targetFolder,
      });
      getFeedback().message.success('上传成功');
      setSelected(uploaded);
      options.onSuccess?.(uploaded);
      await fetchFiles(folder, name);
    } catch (error) {
      options.onError?.(error instanceof Error ? error : new Error('上传失败'));
    } finally {
      setUploading(false);
    }
  };

  const handleConfirm = () => {
    if (!selected) return;
    onSelect(selected);
    onClose();
  };

  return (
    <Modal
      open={open}
      title="文件空间选择"
      width={760}
      onCancel={onClose}
      footer={[
        <Button key="cancel" onClick={onClose}>
          取消
        </Button>,
        <Button key="confirm" type="primary" disabled={!selected} onClick={handleConfirm}>
          选择该文件
        </Button>,
      ]}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex items-center gap-2">
          <Select
            value={folder}
            style={{ width: 140 }}
            onChange={handleFolderChange}
            options={[
              { label: '全部分组', value: 'all' },
              ...folders.map((item) => ({ label: item, value: item })),
            ]}
          />
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="文件名搜索"
            allowClear
            style={{ width: 180 }}
            onPressEnter={handleSearch}
          />
          <Button onClick={handleSearch}>查询</Button>
        </div>
        <AuthGuard perm="infra:file:create">
          <Upload showUploadList={false} customRequest={handleUpload}>
            <Button type="primary" loading={uploading}>
              上传新文件
            </Button>
          </Upload>
        </AuthGuard>
      </div>

      <Spin spinning={loading}>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 min-h-[220px]">
          {files.map((item) => {
            const active = selected?.id === item.id;
            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                className={`border border-solid rounded-lg p-2 cursor-pointer transition-all hover:border-blue-500 ${
                  active
                    ? 'border-blue-500 ring-2 ring-blue-200 dark:ring-blue-900'
                    : 'border-slate-200 dark:border-slate-700'
                }`}
                onClick={() => setSelected(item)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelected(item);
                  }
                }}
              >
                <div className="h-24 bg-slate-100 dark:bg-slate-800 rounded flex items-center justify-center overflow-hidden mb-2">
                  {item.mimeType.startsWith('image/') ? (
                    <img
                      src={item.url}
                      alt={item.name}
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : (
                    <FileTextOutlined className="text-[32px] text-slate-400" />
                  )}
                </div>
                <div className="text-xs truncate font-medium" title={item.name}>
                  {item.name}
                </div>
                <div className="text-[11px] text-slate-400">{formatFileSize(item.size)}</div>
              </div>
            );
          })}
          {!loading && files.length === 0 && (
            <div className="col-span-full flex items-center justify-center text-slate-400 text-sm">
              当前分组暂无文件
            </div>
          )}
        </div>
      </Spin>
    </Modal>
  );
};
