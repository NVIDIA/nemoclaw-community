# SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
# SPDX-License-Identifier: Apache-2.0

"""JSON-lines transport for a real PTY. Only the server chooses argv."""
import base64, fcntl, json, os, pty, select, signal, struct, sys, termios

pid, fd = pty.fork()
if pid == 0:
    os.execvpe(sys.argv[1], sys.argv[1:], os.environ)
buffer = b''
try:
    while True:
        ready, _, _ = select.select([fd, sys.stdin.buffer], [], [])
        if fd in ready:
            try:
                data = os.read(fd, 16384)
            except OSError:
                break
            if not data:
                break
            print(json.dumps({'output': base64.b64encode(data).decode()}), flush=True)
        if sys.stdin.buffer in ready:
            data = os.read(sys.stdin.fileno(), 65536)
            if not data:
                break
            buffer += data
            while b'\n' in buffer:
                line, buffer = buffer.split(b'\n', 1)
                message = json.loads(line)
                if 'input' in message:
                    os.write(fd, message['input'].encode())
                elif 'cols' in message:
                    cols = max(20, min(300, int(message['cols'])))
                    rows = max(5, min(100, int(message['rows'])))
                    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', rows, cols, 0, 0))
finally:
    try:
        os.kill(pid, signal.SIGHUP)
    except ProcessLookupError:
        pass
    os.close(fd)
