python -c "import socket; s=socket.socket(socket.AF_INET,socket.SOCK_DGRAM); s.settimeout(5); s.sendto(b'hello udp',('127.0.0.1',8090)); print(s.recvfrom(65535))"
pause