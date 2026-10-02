import socket, json, sys
def run(code, timeout=180):
    s = socket.create_connection(("127.0.0.1", 9876), timeout=timeout)
    s.sendall(json.dumps({"type": "execute_code", "params": {"code": code}}).encode())
    buf = b""
    while True:
        chunk = s.recv(65536)
        if not chunk: break
        buf += chunk
        try:
            return json.loads(buf.decode())
        except ValueError:
            continue
if __name__ == "__main__":
    print(json.dumps(run(open(sys.argv[1]).read()), indent=1)[:3000])
