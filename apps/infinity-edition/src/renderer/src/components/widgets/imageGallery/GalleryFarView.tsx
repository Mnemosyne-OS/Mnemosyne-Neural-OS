// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The image gallery seen from far away (doc 86 §13): the contact sheet, its
 * menu and its delete confirm, both portaled to the screen. Drawn by
 * ImageGalleryWidget, which owns every state and every operation.
 */
import ImageGalleryFar from '../ImageGalleryFar';
import { DeleteConfirm, GalleryFarMenu, type MenuOps } from './GalleryMenus';
import type { GalleryImage, GalleryMenuState, GalleryVault } from './galleryTypes';

type T = (key: string) => string;

export function GalleryFarView({ vaults, totalKnown, total, selected, onSelectVault, images, onOpen, onNeedMore, loading, pendingNew, onDropFiles, onCellContextMenu, menu, onCloseMenu, picked, otherVaults, ops, confirmOpen, onCancelConfirm, onConfirmDelete, t }: {
  vaults: GalleryVault[] | null;
  totalKnown: boolean;
  total: number;
  selected: string | null;
  onSelectVault: (workspaceId: string | null) => void;
  images: GalleryImage[];
  onOpen: (id: number) => void;
  onNeedMore: () => void;
  loading: boolean;
  pendingNew: number;
  onDropFiles: (files: File[]) => Promise<void>;
  onCellContextMenu: (id: number, clientX: number, clientY: number) => void;
  menu: GalleryMenuState | null;
  onCloseMenu: () => void;
  picked: Set<number>;
  otherVaults: GalleryVault[];
  ops: MenuOps;
  confirmOpen: boolean;
  onCancelConfirm: () => void;
  onConfirmDelete: () => Promise<void>;
  t: T;
}) {
  /** The far menu's title: the one image it acts on. */
  const menuTitle = images.find(i => picked.has(i.chronicleId))?.fileName ?? t('theia.gallery.title');
  const pickedCount = picked.size;
  return (
    <>
    {/* Nothing here is fetched: the sheet shows the thumbnails already in
       `images`, capped at a dozen. Swapping the tree out also unmounts the
       48-cell grid, so zooming away FREES memory rather than spending it. */}
    <ImageGalleryFar
      // `vaults === null` is "the census has not answered"; `!totalKnown`
      // is "this vault's own count has not". Only the second one covers a
      // vault SWITCH, where the list is long since known.
      total={vaults !== null && totalKnown ? total : null}
      vaults={vaults}
      selectedVaultId={selected}
      onSelectVault={onSelectVault}
      thumbs={images.map(i => ({ id: i.chronicleId, url: i.thumbDataUrl, filePath: i.filePath, fileName: i.fileName }))}
      onOpen={onOpen}
      onNeedMore={onNeedMore}
      loading={loading}
      pendingNew={pendingNew}
      t={t}
      // Drop-to-import, zoomed out too (field: « on peut dezoomer et clic
      // autre part pour le poser ») — the vault row above already lets you
      // pick the target from here; the near view's own door, just also
      // open at a distance so it never forces a zoom-in first. Far owns
      // its own native drop zone (doc 96 §10.1) — it only needs to know
      // WHERE the files go and whether that's even possible right now.
      onDropFiles={(files) => { void onDropFiles(files); }}
      dropEnabled={!!selected}
      onCellContextMenu={onCellContextMenu}
    />
    {menu && (
      <GalleryFarMenu
        menu={menu} title={menuTitle} onClose={onCloseMenu}
        pickedCount={pickedCount} otherVaults={otherVaults} ops={ops} t={t}
      />
    )}
    {confirmOpen && <DeleteConfirm where="screen" count={pickedCount} onCancel={onCancelConfirm} onConfirm={onConfirmDelete} t={t} />}
    </>
  );
}
