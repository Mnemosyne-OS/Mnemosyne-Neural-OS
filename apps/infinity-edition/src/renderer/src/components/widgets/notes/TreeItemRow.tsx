// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import React from 'react';
import { RowProps } from './NotesAppTypes';
import TreeItemFileRow from './TreeItemFileRow';
import TreeItemFolderRow from './TreeItemFolderRow';

/**
 * Dispatcher component that renders either a Folder Row or a File Row in the notes explorer sidebar
 * depending on whether the target node is a directory.
 *
 * @param props - Composite row configurations.
 */
export default function TreeItemRow(props: RowProps) {
  const { file } = props;

  if (!file || !file.path) {
    return null;
  }

  if (file.isDirectory) {
    return <TreeItemFolderRow {...props} />;
  }

  return <TreeItemFileRow {...props} />;
}
