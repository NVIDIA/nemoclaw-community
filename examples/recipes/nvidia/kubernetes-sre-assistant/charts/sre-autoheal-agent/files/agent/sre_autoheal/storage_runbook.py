# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES.
# SPDX-License-Identifier: Apache-2.0
"""Deterministic, human-only guest follow-up; this module executes nothing."""
import re
import shlex


def guest_steps(record):
    """Conditional simple-partition guidance, never guess an OS or LVM layout."""
    steps = [
        'Admin: review this incident, confirm the exact VM/PVC attachment and a usable backup or snapshot, then share an admin-approved procedure with the VM owner.',
        'VM owner: use your approved console/access method. The SRE agent does not log in, execute guest commands, stop or reboot the VM.',
        'Inside the guest, inspect the OS and storage layout: cat /etc/os-release; lsblk -b -o NAME,TYPE,SIZE,FSTYPE,MOUNTPOINTS; findmnt -o SOURCE,FSTYPE,TARGET.',
    ]
    if record.get('outcome') not in ('guest_growth_needed', 'guest_verification_needed', 'healed'):
        steps.append('Do not grow the guest partition or filesystem until the admin verifies PVC expansion completed, resize conditions cleared, and the guest sees the larger disk. The PVC expansion in this incident is not verified; investigate the PVC status/events first and do not repeat an outstanding resize.')
        return steps
    steps.append('Confirm the guest sees the larger disk. If it does not, stop and contact the virtualization/storage admin; do not repeat PVC expansion.')
    device = record.get('guest_device') or ''
    mount = record.get('guest_mount') or ''
    filesystem = record.get('guest_filesystem') or ''
    partition = re.fullmatch(r'((?:vd|sd|xvd)[a-z]+)([1-9][0-9]*)', device)
    mount_valid = (isinstance(mount, str) and mount.startswith('/')
                   and len(mount) <= 256 and not any(ord(c) < 32 or ord(c) == 127 for c in mount))
    if (record.get('guest_mapping_current') and partition and mount_valid
            and filesystem in ('ext4', 'xfs')):
        disk, number = partition.groups()
        quoted_mount = shlex.quote(mount)
        steps.append(f'Only after the admin confirms /dev/{device} is the simple, growable partition for {quoted_mount} on /dev/{disk}, with no LVM, encryption, RAID or intervening partition: check tool availability with command -v growpart and command -v {"resize2fs" if filesystem == "ext4" else "xfs_growfs"}. Tool packages depend on the guest OS; do not select a procedure from the distro name alone.')
        steps.append(f'Preview the partition change first: sudo growpart --dry-run /dev/{disk} {number}. Stop on errors or an unexpected partition layout.')
        steps.append(f'After approval, if the partition is smaller than the enlarged disk: sudo growpart /dev/{disk} {number}. Confirm the kernel reports the larger partition before the filesystem step; NOCHANGE can mean it is already grown, but must be verified.')
        command = f'sudo resize2fs /dev/{device}' if filesystem == 'ext4' else f'sudo xfs_growfs {quoted_mount}'
        steps.append(f'For the verified {filesystem} filesystem only, grow it to its available underlying size: {command}. Stop on errors; do not substitute tools for another filesystem.')
        steps.append(f'Verify the affected mount: df -h -- {quoted_mount}; findmnt --target {quoted_mount}; lsblk -b. Send the timestamped results to the admin.')
    else:
        steps.append('Current simple-partition/filesystem mapping is unavailable or unsupported. Admin must obtain current lsblk/findmnt output and supply an admin-approved procedure; do not apply generic growpart/resize2fs commands to LVM, encrypted, RAID, Windows or unknown layouts.')
    steps.append('Agent: continue PVC size and guest-usage observation. Guest-agent responses without source timestamps are not proof of recovery. Keep the operation locked until the admin verifies recovery and reconciles the recorded incident; never shrink the PVC or clear a lock during an outstanding resize.')
    return steps


_COMMON = [
    'The SRE agent made no change. Confirm the PVC, owner and a usable backup before any step below.',
    'Read-only first: kubectl get pvc {pvc} -n {namespace} -o yaml; kubectl describe pvc {pvc} -n {namespace}.',
]
_KIND_STEPS = {
    'node-local': [
        'Node-local storage: the PVC size is nominal and usage consumes the node disk. Check the node filesystem that backs the volume, not only the PVC.',
        'Free space by application-level cleanup or log rotation. Do not delete files on the node directly.',
        'To grow: create a larger PVC on a node with capacity, stop writers, copy the data, switch the workload to the new PVC, verify, then retire the old one.',
    ],
    'nfs': [
        'NFS: the PVC capacity is nominal. Check free space and quota on the NFS server export that backs this volume.',
        'Ask the storage admin to raise the export quota or move the data to a larger export. Kubernetes cannot grow it.',
        'After the server-side change, confirm usage with df -h inside the workload; no PVC change is normally needed.',
    ],
    'shared-filesystem': [
        'Shared (RWX/ROX) or non-Filesystem volume: automatic expansion is not supported. Review the backing system with its administrator.',
        'Check whether the provider supports online expansion for this volume type and whether other consumers are attached.',
    ],
    'generic': [
        'This StorageClass does not allow expansion. Ask the storage admin whether the driver supports it and, if so, whether to set allowVolumeExpansion.',
        'Otherwise snapshot or back up the volume, restore into a larger PVC, switch the workload, verify, then retire the old PVC.',
    ],
}


def volume_steps(record):
    """Provider-neutral, human-only guidance for volumes that cannot be expanded."""
    values = {'pvc': record.get('pvc', ''), 'namespace': record.get('namespace', '')}
    steps = [step.format(**values) for step in _COMMON]
    steps.extend(_KIND_STEPS.get(record.get('storage_kind'), _KIND_STEPS['generic']))
    steps.append('Agent: keep observing utilization and re-notify only after the dedupe window if it is still above threshold.')
    return steps
