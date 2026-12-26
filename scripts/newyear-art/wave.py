# 방송 화면용 손 흔드는 양 — 5장면(가만히·웃는 눈·손 42/60/78도)을 옆으로 이어 붙임. 먼저:
#   for a in "0 -5" "1 -5 blink" "3 42" "4 60" "5 78": sheep.py 420 36 /tmp/b3/f번호.png 각도 [blink]
import cv2,numpy as np
F=[cv2.imread(f'/tmp/b3/f{i}.png',-1)[12:273,10:420] for i in (0,1,3,4,5)]
cv2.imwrite('/home/claude/ruru-order/public/newyear/sheep-wave.webp',np.hstack(F),[cv2.IMWRITE_WEBP_QUALITY,82])
