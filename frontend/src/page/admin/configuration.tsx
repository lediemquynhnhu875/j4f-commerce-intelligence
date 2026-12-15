"use client";

import { WorkspaceLayout } from "@/components/layout/workspace-layout";
import { Badge, Empty, Icon, Panel, Stat } from "@/components/ui";
import { useWorkspaceData } from "@/lib/use-workspace-data";
import { exportAdminWorkspace, loadAdminSummary } from "@/lib/workspace-data";
import type { SystemSummary } from "@/types/api";

const loadConfiguration = (signal: AbortSignal) =>
  loadAdminSummary("configuration", signal);

export default function AdminConfiguration() {
  const { data, loading, error, refresh } = useWorkspaceData(loadConfiguration);
  return (
    <WorkspaceLayout
      page="configuration"
      loading={loading}
      error={error}
      canExport={Boolean(data)}
      onExport={exportAdminWorkspace}
      onRefresh={refresh}
    >
      {data && <ModelVersions versions={data.versions ?? []} />}
    </WorkspaceLayout>
  );
}

function ModelVersions({ versions }: { versions: SystemSummary["versions"] }) {
  const latest = versions[0];
  return (
    <>
      {latest && (
        <div className="stats-grid three">
          <Stat
            label="Mô hình đang áp dụng"
            value={latest.model_version ?? "Chưa ghi nhận"}
            note="Phiên bản Model A gần nhất"
            icon="sparkles"
          />
          <Stat
            label="Bộ quy tắc (Pipeline)"
            value={latest.pipeline_version}
            note="Quy tắc tạo gợi ý từ bằng chứng"
            tone="blue"
            icon="sliders"
          />
          <Stat
            label="Bộ phân loại (Taxonomy)"
            value={latest.taxonomy_version ?? "Chưa ghi nhận"}
            note="Phân nhóm sản phẩm tương đồng"
            tone="green"
            icon="shield"
          />
        </div>
      )}
      <Panel
        title="Phiên bản mô hình đã sử dụng"
        action={
          <Badge tone="purple">
            <Icon name="lock" size={12} /> Chỉ đọc
          </Badge>
        }
      >
        <div className="table-card responsive-kv-card">
          <div className="table-scroll">
            <table className="responsive-kv-table">
              <thead>
                <tr>
                  <th>MÔ HÌNH</th>
                  <th>PIPELINE</th>
                  <th>TAXONOMY</th>
                  <th>SỬ DỤNG GẦN NHẤT</th>
                </tr>
              </thead>
              <tbody>
                {versions.map((version, index) => (
                  <tr key={index}>
                    <td className="responsive-kv-title">{version.model_version ?? "Chưa ghi nhận"}</td>
                    <td data-label="Pipeline">{version.pipeline_version}</td>
                    <td data-label="Taxonomy">{version.taxonomy_version ?? "Chưa ghi nhận"}</td>
                    <td data-label="Sử dụng gần nhất">{new Date(version.last_used).toLocaleString("vi-VN")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        {!versions.length && <Empty title="Chưa ghi nhận phiên bản" />}
      </Panel>
    </>
  );
}
