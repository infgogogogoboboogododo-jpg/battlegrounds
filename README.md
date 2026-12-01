# 탑뷰 배틀로얄

Node.js + WebSocket 으로 만든 2D 탑뷰 온라인 슈팅 게임입니다. 판정은 전부 서버가 합니다.

## 로컬 실행
```bash
npm install
npm start        # http://localhost:3000
npm test         # 서버 없이 게임 로직 시뮬레이션
```

## 조작
| 키 | 동작 |
|---|---|
| WASD | 이동 |
| 마우스 / 클릭 | 조준 / 발사 (소모품은 클릭으로 사용) |
| 1-4, 휠 | 슬롯 선택 |
| R | 장전 |
| E | 줍기 (가방이 가득 차면 교체) |
| Q | 버리기 |
| F | 사용 |
| Enter | 채팅 |

모바일은 왼쪽 스틱으로 이동, 오른쪽 스틱으로 조준과 발사, 오른쪽 버튼으로 장전, 사용, 줍기, 버리기를 합니다.

## 무기와 아이템 (총 37종)
**총기**: 권총, 리볼버, 마이크로 SMG, 기관단총, AK-47, 돌격소총, 데저트이글, DMR, 저격총, 경기관총, 미니건(쏘는 동안 느려짐)
**샷건**: 샷건, 쌍열 샷건, 자동 샷건
**특수 화기**
- RPG-7: 폭발 반경 150, 가까이서 쏘면 자폭 피해
- 유탄발사기: 4연발 폭발탄
- 대물저격총: 사람을 관통
- 레일건: 사람과 벽을 모두 관통
- 화염방사기: 짧은 사거리에 지속 피해
- 스턴건: 맞으면 1.6초 동안 거의 못 움직이고 못 쏨
- 석궁, 부메랑(오가는 길에 각각 맞음, 돌아오면 탄 회복), 표창(3방향 부채꼴), 투척 단검
**야구방망이**: 근접 타격과 함께 공을 날리고, 공은 벽에 최대 2번 튕기며 넉백
**근접(탄약 무한)**: 단검, 카타나(넓고 강함), 프라이팬(큰 넉백과 짧은 스턴), 전기톱(초고속 연타)
**투척/설치**: 수류탄, 다이너마이트(반경 185), 연막탄, 화염병(6초 불바다), 섬광탄(시야가 하얗게), 지뢰
**회복/버프**: 구급상자(+60 HP, 2.5초), 에너지드링크(15초 이동속도 ↑)
죽으면 가진 아이템을 전부 떨어뜨립니다.

## GitHub + Render 배포
1. 이 폴더를 GitHub 저장소에 올립니다.
   ```bash
   git init && git add . && git commit -m "init"
   git branch -M main
   git remote add origin https://github.com/<아이디>/<저장소>.git
   git push -u origin main
   ```
2. Render 대시보드 → **New → Blueprint** → 저장소 선택 (`render.yaml` 을 자동 인식).
   수동으로 만들 땐 **Web Service**, Build `npm install`, Start `npm start`.
3. 환경변수 `SESSION_SECRET` 은 blueprint 가 자동 생성합니다. 수동 생성이면 긴 랜덤 문자열을 직접 넣으세요.
4. 배포가 끝나면 `https://<이름>.onrender.com` 으로 접속합니다. 게스트 로그인이 기본으로 켜져 있습니다.

### GitHub 로그인 (선택)
GitHub → Settings → Developer settings → OAuth Apps → New OAuth App
- Authorization callback URL: `https://<이름>.onrender.com/auth/github/callback`
- 발급된 값을 Render 환경변수 `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` 에 넣고 재배포합니다.
- 게스트를 끄려면 `DISABLE_GUEST=1`.

### 알아둘 점
- 무료 플랜은 접속이 없으면 잠들고, 다시 깨어나는 데 30~60초쯤 걸립니다.
- 게임 상태는 메모리에만 있으므로 인스턴스는 1개로 유지하세요.
- 연막은 화면에서만 가려 줍니다. 서버는 연막 안의 플레이어 위치도 그대로 보내므로, 치팅까지 막으려면 서버에서 걸러야 합니다.

## 파일 구조
```
server.js        HTTP, 로그인, WebSocket, 게임 루프
game.js          게임 규칙 (무기, 충돌, 아이템, 폭발)
public/          index.html, client.js
test/sim.js      무작위 시뮬레이션 테스트
render.yaml      Render 배포 설정
```
무기 수치는 `game.js` 맨 위의 `WEAPONS` 표에서 바꾸면 됩니다.
