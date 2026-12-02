"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ROLE_LABELS, ROLES, type UserRole } from "@/lib/constants";
import { StatusBadge } from "./StatusBadge";
import {
  DetailHistoryDrawer,
  type DetailDrawerItem,
} from "./DetailHistoryDrawer";

interface AdminUserRow {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  departmentId: string | null;
  departmentName: string | null;
  active: boolean;
}

interface DepartmentOption {
  id: string;
  name: string;
  code: string;
}

export function AdminUsersClient({ currentUserId }: { currentUserId: string }) {
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);
  const [historyItem, setHistoryItem] = useState<DetailDrawerItem | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<UserRole>("department_user");
  const [departmentId, setDepartmentId] = useState("");
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/users", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load users");
      setUsers(json.users ?? []);
      setDepartments(json.departments ?? []);
    } catch (err: unknown) {
      setMessage({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to load users",
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  function openCreate() {
    setEditingId(null);
    setName("");
    setEmail("");
    setRole("department_user");
    setDepartmentId(departments[0]?.id ?? "");
    setPassword("");
    setModalOpen(true);
  }

  function openEdit(u: AdminUserRow) {
    setEditingId(u.id);
    setName(u.name);
    setEmail(u.email);
    setRole(u.role);
    setDepartmentId(u.departmentId ?? departments[0]?.id ?? "");
    setPassword("");
    setModalOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const payload: Record<string, unknown> = {
        name: name.trim(),
        role,
        departmentId: role === "department_user" ? departmentId : null,
      };
      if (!editingId) {
        payload.email = email.trim();
        payload.password = password;
      } else if (password.trim()) {
        payload.password = password;
      }

      const res = await fetch(
        editingId ? `/api/admin/users/${editingId}` : "/api/admin/users",
        {
          method: editingId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save user");
      setModalOpen(false);
      setMessage({
        kind: "ok",
        text: editingId
          ? `Updated user ${name.trim()}.`
          : `Created user ${email.trim()}.`,
      });
      await loadUsers();
    } catch (err: unknown) {
      setMessage({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to save user",
      });
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(u: AdminUserRow) {
    if (u.id === currentUserId) return;
    const label = u.active ? "deactivate" : "reactivate";
    if (!window.confirm(`Confirm ${label} user "${u.name}"?`)) return;
    try {
      const res = u.active
        ? await fetch(`/api/admin/users/${u.id}`, { method: "DELETE" })
        : await fetch(`/api/admin/users/${u.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ active: true }),
          });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `Failed to ${label} user`);
      setMessage({
        kind: "ok",
        text: `${u.active ? "Deactivated" : "Reactivated"} ${u.name}.`,
      });
      await loadUsers();
    } catch (err: unknown) {
      setMessage({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to update user",
      });
    }
  }

  function openHistory(u: AdminUserRow) {
    setHistoryItem({
      entityType: "User",
      entityId: u.id,
      title: u.name,
      subtitle: `${u.email} | ${ROLE_LABELS[u.role]}`,
      fields: [
        { label: "Name", value: u.name },
        { label: "Email", value: u.email },
        { label: "Role", value: `${ROLE_LABELS[u.role]} (${u.role})` },
        { label: "Department", value: u.departmentName ?? "-" },
        { label: "Status", value: u.active ? "Active" : "Inactive" },
      ],
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-300 pb-2">
        <div>
          <h2 className="text-lg font-semibold text-gray-800">Users</h2>
          <p className="text-xs text-gray-600">
            Manage user accounts, roles, and department assignments.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="bg-navy hover:bg-navyHover text-white text-xs font-medium px-3.5 py-1.5 rounded-sm"
        >
          Add User
        </button>
      </div>

      {message && (
        <div
          className={`border rounded-sm px-3 py-2 text-sm ${
            message.kind === "ok"
              ? "border-green-300 text-green-700"
              : "border-red-300 text-red-700"
          }`}
        >
          {message.text}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full border-collapse border border-gray-300 text-sm">
          <thead>
            <tr className="bg-gray-100 text-xs">
              <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                Name
              </th>
              <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                Email
              </th>
              <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                Role
              </th>
              <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                Department
              </th>
              <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                Status
              </th>
              <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td
                  colSpan={6}
                  className="border border-gray-300 px-3 py-4 text-center text-gray-600"
                >
                  Loading...
                </td>
              </tr>
            ) : (
              users.map((u) => (
                <tr
                  key={u.id}
                  className={u.active ? "hover:bg-gray-50" : "bg-gray-50 text-gray-500"}
                >
                  <td className="border border-gray-300 px-3 py-2 font-medium">
                    {u.name}
                  </td>
                  <td className="border border-gray-300 px-3 py-2 text-xs">
                    {u.email}
                  </td>
                  <td className="border border-gray-300 px-3 py-2 whitespace-nowrap text-xs">
                    {ROLE_LABELS[u.role]} ({u.role})
                  </td>
                  <td className="border border-gray-300 px-3 py-2 whitespace-nowrap text-xs">
                    {u.departmentName ?? "-"}
                  </td>
                  <td className="border border-gray-300 px-3 py-2 whitespace-nowrap">
                    <StatusBadge tone={u.active ? "green" : "red"}>
                      {u.active ? "Active" : "Inactive"}
                    </StatusBadge>
                  </td>
                  <td className="border border-gray-300 px-3 py-2 whitespace-nowrap space-x-2 text-xs">
                    <button
                      type="button"
                      onClick={() => openEdit(u)}
                      className="text-navy hover:underline"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => openHistory(u)}
                      className="text-navy hover:underline"
                    >
                      History
                    </button>
                    {u.id !== currentUserId && (
                      <button
                        type="button"
                        onClick={() => void toggleActive(u)}
                        className={
                          u.active
                            ? "text-red-700 hover:underline"
                            : "text-green-700 hover:underline"
                        }
                      >
                        {u.active ? "Deactivate" : "Reactivate"}
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center p-4 overflow-y-auto"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="w-full max-w-md bg-white border border-gray-400 rounded-sm my-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-navy text-white px-4 py-2.5 flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                {editingId ? "Edit User" : "Add User"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="border border-gray-300 px-2 py-0.5 text-xs rounded-sm hover:bg-navyHover"
              >
                Close
              </button>
            </div>
            <form onSubmit={handleSave} className="p-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Email
                </label>
                <input
                  type="email"
                  required
                  disabled={Boolean(editingId)}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white disabled:bg-gray-100 disabled:text-gray-600 focus:outline-none focus:border-navy"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Role
                </label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
                >
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABELS[r]} ({r})
                    </option>
                  ))}
                </select>
              </div>

              {role === "department_user" && (
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Department
                  </label>
                  <select
                    required
                    value={departmentId}
                    onChange={(e) => setDepartmentId(e.target.value)}
                    className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
                  >
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  {editingId
                    ? "New Password (leave blank to keep current)"
                    : "Password (minimum 8 characters)"}
                </label>
                <input
                  type="password"
                  required={!editingId}
                  minLength={editingId ? 0 : 8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-gray-200">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="border border-gray-400 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs px-3 py-1.5 rounded-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="bg-navy hover:bg-navyHover text-white text-xs font-medium px-4 py-1.5 rounded-sm disabled:opacity-60"
                >
                  {saving ? "Saving..." : "Save"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <DetailHistoryDrawer
        item={historyItem}
        onClose={() => setHistoryItem(null)}
      />
    </div>
  );
}
