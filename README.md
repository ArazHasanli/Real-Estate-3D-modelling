# Daşınmaz əmlak 3D POC

Tikinti şirkətlərinin öz saytlarına (iframe ilə) yerləşdirə biləcəyi 3D veb-demo. Alıcı binanı 3D-də
fırladır, mənzillərin statusunu rənglərdən görür, mənzil kartını açır, mənzilin içində otaqdan otağa
gəzir və balkondan həmin mərtəbənin real hündürlüyündən mənzərəyə baxır.

Bütün həndəsə **kodla, bir JSON faylından** (`public/data/project.json`) qurulur. Blender və ya başqa
3D redaktor istifadə olunmur. Yeni layihə üçün yeni JSON faylı yazmaq kifayətdir.

## Mündəricat

- [Vəziyyət](#vəziyyət)
- [İşə salmaq](#işə-salmaq)
- [Texnologiyalar](#texnologiyalar)
- [Qovluq strukturu](#qovluq-strukturu)
- [Saytda yerləşdirmə (iframe)](#saytda-yerləşdirmə-iframe)
- [Data modeli: project.json](#data-modeli-projectjson)
- [Arxitektura](#arxitektura)
- [Performans (mobil)](#performans-mobil)
- [Mebel modelləri](#mebel-modelləri)
- [Məlum məhdudiyyətlər və açıq məsələlər](#məlum-məhdudiyyətlər-və-açıq-məsələlər)

## Vəziyyət

| # | Mərhələ | Vəziyyət |
|---|---|---|
| 1 | Vite + TS + Three.js skeleti, tiplər, nümunə JSON (20 mənzil) | ✅ |
| 2 | JSON-dan bina: mərtəbələr, plitələr, fasad, balkonlar, orbit kamera | ✅ |
| 3 | Mənzillər statusa görə rənglənir, hover tooltip | ✅ |
| 4 | Klik → yan panel: 2D SVG plan, qiymət, 1 m² qiyməti, düymələr | ✅ |
| 5 | İnteryer: divarlar, qapı/pəncərə boşluqları, döşəmə, mebel | ✅ (mebel GLB-ləri yüklənməyib, bax [Mebel modelləri](#mebel-modelləri)) |
| 6 | Tur: hotspot-larla otaqdan otağa, hamar kamera keçidləri | ✅ |
| 7 | Balkon görünüşü real mərtəbə hündürlüyündən, ətraf mühit | ✅ |
| 8 | İşıq, kölgə, gecə/gündüz, mobil performans | ✅ |
| 9 | iframe-də yerləşdirmə, "Müraciət et" → mailto, ana saytla mesajlaşma | ✅ |

## İşə salmaq

Tələb: Node.js 20+ (LTS).

```bash
npm install
npm run dev          # http://localhost:5173
npm run dev -- --host  # eyni Wi-Fi-dakı telefondan açmaq üçün (Network ünvanı)
npm run build        # tip yoxlaması + dist/ qovluğuna statik build
npm run preview      # build-i lokal yoxlamaq
npm run typecheck    # yalnız TypeScript yoxlaması
```

Build nəticəsi (`dist/`) statik fayllardır, backend lazım deyil. `vite.config.ts`-də `base: './'`
olduğu üçün build istənilən alt-ünvanda və iframe-in içində işləyir.

## Saytda yerləşdirmə (iframe)

`dist/` qovluğunu istənilən statik hostinqə yükləyin: Netlify, GitHub Pages, S3, nginx və s.
Sonra şirkətin saytına bu kodu əlavə edin:

```html
<iframe
  src="https://3d.sizin-sayt.az/index.html"
  title="3D yaşayış kompleksi"
  allow="fullscreen"
  style="width: 100%; height: 640px; border: 0;"
></iframe>
```

İşləyən nümunə build-in içindədir: `dist/embed-example.html`. Lokal olaraq `npm run build` və
`npm run preview` işlədin, sonra http://localhost:4173/embed-example.html ünvanını açın.

### URL parametrləri

| Parametr | Nümunə | Təsir |
|---|---|---|
| `apartment` | `index.html?apartment=A-3-02` | Səhifə açılanda həmin mənzilin kartı açılır (birbaşa link) |
| `project` | `index.html?project=blok-b.json` | `data/` qovluğundan başqa layihə faylını yükləyir. Yalnız sadə fayl adı qəbul edilir; URL və ya yol verilsə, standart `project.json` yüklənir |

### "Müraciət et"

- `project.contact.email` verilibsə, düymə `mailto:` linkidir. Mövzu və mətn avtomatik doldurulur:
  mənzil, mərtəbə, otaq sayı, sahə, qiymət və alıcı üçün "Adım / Telefon" sətirləri.
- `mailto:` yalnız cihazda e-poçt proqramı qurulubsa işləyir. Çox kompüterdə (məs. Windows-da
  qurulmamış yeni Outlook) heç nə baş vermir. Ona görə klikdən sonra panel əlavə yollar göstərir:
  "Gmail-də yaz" və "Outlook-da yaz" (veb-poçtda hazır məktub açılır), ünvan + "Ünvanı kopyala",
  "Məktubun mətnini kopyala". Kopyalama iframe-də işləsin deyə ana sayt iframe-ə
  `allow="clipboard-write"` verməlidir (`embed-example.html`-ə baxın).
- E-poçt verilməyibsə, düymə yalnız ana sayta `inquiry` mesajı göndərir (aşağıya bax). Şirkət öz
  formunu və ya CRM-ini bu mesaja bağlaya bilər.

### Ana saytla mesajlaşma (`postMessage`)

iframe-in ana sayta göndərdiyi mesajların hamısında `source: 're3d'` olur:

| `type` | Nə vaxt | Əlavə sahələr |
|---|---|---|
| `ready` | Səhnə yüklənəndə | `project` (ad) |
| `apartmentSelected` | Mənzil kartı açılanda | `apartment` |
| `inquiry` | "Müraciət et" basılanda | `apartment` |

`apartment` = `{ id, floor, rooms, area, price, currency, status }`. Bunlar yalnız açıq elan
məlumatlarıdır, buna görə mesajlar `targetOrigin: '*'` ilə göndərilir.

Ana sayt iframe-ə bu əmri göndərə bilər:

```js
iframe.contentWindow.postMessage({ source: 're3d-host', type: 'openApartment', id: 'A-3-02' }, '*');

window.addEventListener('message', (e) => {
  if (e.source !== iframe.contentWindow || e.data?.source !== 're3d') return;
  if (e.data.type === 'inquiry') openMyForm(e.data.apartment.id);
});
```

### Hostinq qeydləri

- Build nisbi yollarla qurulur (`base: './'`), ona görə istənilən alt-qovluqda işləyir.
- Server `X-Frame-Options: DENY` və ya məhdudlaşdırıcı `Content-Security-Policy: frame-ancestors`
  göndərməməlidir. Əks halda iframe açılmaz.
- iframe-də `sandbox` istifadə olunursa, ən azı `allow-scripts allow-same-origin` lazımdır.
  Sandbox-lu iframe-də brauzerlər mailto linkini bloklaya bilər; bu, sınanmayıb. Belə halda
  `allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation` əlavə edin və ya müraciəti `inquiry`
  mesajı ilə ana saytda emal edin.
- **Tam ekran** düyməsi yalnız `allow="fullscreen"` olduqda görünür. iPhone Safari element üçün tam
  ekranı dəstəkləmir, orada düymə gizlənir.

## Texnologiyalar

- **Vite 6** + **TypeScript 5** (strict, `noUncheckedIndexedAccess`)
- **Three.js 0.170**: `OrbitControls`, `Raycaster`, `GLTFLoader`, `BufferGeometryUtils`
- UI framework yoxdur: sadə TS + CSS. Bütün UI mətnləri Azərbaycan dilindədir.

## Qovluq strukturu

```
src/
  main.ts              giriş nöqtəsi: JSON-u yükləyir, modulları birləşdirir, UI hadisələri
  types.ts             project.json üçün tiplər + validateProject()
  embed.ts             iframe: URL parametrləri, postMessage, mailto, tam ekran
  scene/
    setup.ts           renderer, kamera, işıqlar, səma, duman, torpaq, gecə/gündüz, render loop
    geometry.ts        ümumi həndəsə köməkçiləri (extrude, seqment qutusu, birləşdirmə)
    building.ts        bina: divar gövdəsi, plitələr, mənzil panelləri, balkonlar
    status.ts          status rəngləri, hover/seçim vurğusu, raycast ilə mənzil seçimi
    context.ts         ətraf mühit: qonşu binalar (prosedur fasad teksturu), yollar, ağaclar
    interior.ts        interyer (lazy-load): döşəmə, divarlar + boşluqlar, tavan, mebel, hotspot-lar
    tour.ts            tur: rejimlər, kamera uçuşları, balkon görünüşü
  ui/
    panel.ts           mənzil kartı (yan panel / telefonda aşağıdan vərəq)
    plan.ts            2D SVG plan
    tooltip.ts         hover tooltip
    tourNav.ts         turda otaq düymələri
    format.ts          Azərbaycan rəqəm formatı (1.234,5)
  styles.css
public/
  data/project.json    layihənin bütün məlumatları
  embed-example.html   saytda yerləşdirmə nümunəsi (mesaj jurnalı ilə)
  models/              CC0 mebel GLB faylları
```

## Data modeli: project.json

Vahidlər metrdir. Plan koordinatları `[x, z]`, döşəmə müstəvisindədir və başlanğıc binanın küncüdür.
Tiplər `src/types.ts`-də, yoxlama isə `validateProject()`-dadır: səhv JSON səssizcə yanlış göstərilmir,
aydın xəta mesajı verir.

### Ümumi quruluş

```jsonc
{
  "project":   { "name": "Demo Residence", "currency": "AZN",
                 "contact": { "email": "sales@example.com" } },   // ixtiyari; "Müraciət et" üçün
  "building":  { "id": "A", "floors": 5, "floorHeight": 3.0,
                 "footprint": [[0,0],[24,0],[24,14],[0,14]] },
  "apartmentTypes": [ /* aşağıda */ ],
  "apartments":     [ /* aşağıda */ ],
  "context":        { /* ixtiyari, aşağıda */ }
}
```

### Mənzil tipi (`apartmentTypes[]`)

Koordinatlar **lokaldır**: fasad xətti `z = 0`-dır, balkon `z < 0` tərəfdə (çöldə) yerləşir.

| Sahə | Təsvir |
|---|---|
| `id`, `rooms`, `area`, `balconyArea` | ID, otaq sayı, sahə (m², balkonsuz), balkon sahəsi |
| `outline` | Mənzilin xarici konturu (poliqon) |
| `roomsLayout[]` | `name`, `polygon`, `hotspot` (turda kameranın yeri), `floor`: `"wood"` \| `"tile"` (ixtiyari, standart `wood`) |
| `balcony` | `polygon`, `hotspot` |
| `interior` | ixtiyari. Yoxdursa, bu tip üçün "İçəriyə bax" düyməsi göstərilmir |

`interior` bölməsi:

```jsonc
"interior": {
  "doors":   [ { "position": [6, 7], "width": 1.0 } ],      // divar xəttinin üstündə bir nöqtə
  "windows": [ { "position": [1.9, 0], "width": 1.8 } ],
  "furniture": [
    { "model": "loungeSofa.glb",   // public/models/ altında fayl adı (yalnız ad, yol yox)
      "position": [0.55, 2.3],     // planda mərkəz
      "rotation": 90,              // dərəcə, yuxarıdan saat əqrəbinin əksinə; 0 = ön tərəf +z
      "size": [2.2, 0.85, 0.9] }   // [en x, hündürlük y, dərinlik z] — model bu qutuya sığdırılır
  ]
}
```

Qapı və pəncərə `position` nöqtəsinin yaxınlığındakı (5 sm) divar xəttinə avtomatik bağlanır. Qapı
2,1 m hündürlüyündə boşluq açır. Pəncərə 0,9 m-dən 2,3 m-ə qədər boşluq açır və onu şüşə ilə doldurur.

### Mənzil (`apartments[]`)

```jsonc
{ "id": "A-3-02", "floor": 3, "type": "T2",
  "offset": [12, 0], "rotation": 0,
  "price": 133000, "status": "available" }   // available | reserved | sold
```

Yerləşdirmə qaydası: `dünya = offset + rotateY(lokal, rotation)`. `rotation` dərəcə ilə verilir,
yuxarıdan baxanda saat əqrəbinin əksinədir. Demo-da 01/02 mənzilləri `z = 0`-a baxır
(`rotation: 0`), 03/04 isə `z = 14`-ə baxır (`rotation: 180`, `offset` uzaq küncdədir).

### Ətraf mühit (`context`, ixtiyari)

Yalnız görüntü üçündür (balkon, pəncərələr, orbit). İnteraktiv deyil.

```jsonc
"context": {
  "buildings": [ { "footprint": [[0,-44],[24,-44],[24,-26],[0,-26]], "height": 12 } ],
  "roads":     [ [[-70,-16],[94,-16],[94,-9],[-70,-9]] ],
  "trees":     [ [-20,-6], [-12,-6] ]
}
```

## Arxitektura

### Başlanğıc axını (`main.ts`)

1. `project.json` yüklənir və `validateProject()` ilə yoxlanılır.
2. `createScene()` renderer, kamera, işıqlar, səma və torpağı yaradır.
3. `buildBuilding()` və `buildContext()` həndəsəni qurur, `enableShadows()` kölgələri aktivləşdirir.
4. `wireInteraction()` hover, klik, panel və turu birləşdirir.
5. `startLoop()` render dövrəsini başladır.

### Bina (`building.ts`)

- **Divar gövdəsi:** binanın oturacağı tam hündürlüyə qaldırılır (`extrudeXZ`).
- **Plitələr:** hər mərtəbədə və damda olur, oturacaqdan 15 sm böyükdür (`offsetPolygon`).
- **Mənzil panelləri:** hər mənzil üçün ayrıca mesh-dir və fasad kənarında (`z = 0`) yerləşir.
  `userData.apartmentId` daşıyır. Rəngləmə və raycast bu panellər üzərində işləyir.
- Statik hissələr (divarlar, plitələr, məhəccərlər) material üzrə **bir mesh-də birləşdirilir**.

### Status və seçim (`status.ts`)

- Hər status üçün iki material var: adi və vurğulanmış. Bütün panellər onları paylaşır.
- `setHover` / `setSelected` bir-birindən asılı deyil. Panel bu ikisindən biri olduqda vurğulanır.
- Raycast divarları, plitələri və qonşu binaları da yoxlayır, buna görə arxada qalan mənzil seçilmir.
- Gecə rejimində panellər öz-özünə işıqlanır (`setStatusNight`).

### İnteryer (`interior.ts`, lazy-load)

- `tour.ts` bu modulu yalnız "İçəriyə bax" düyməsinə basılanda `import()` ilə yükləyir. Bu ayrıca
  chunk-dır (~50 KB, gzip ilə ~15 KB) və `GLTFLoader` da onun içindədir.
- **Divarlar:** bütün otaq poliqonlarının və konturun kənarları xətlər üzrə qruplaşdırılır. Üst-üstə
  düşən kənarlar (iki otağın ortaq divarı) birləşdirilir, sonra qapı və pəncərə boşluqları kəsilir.
  Hər divar hissəsi bir qutudur.
- **Mebel:** GLB yüklənir, `size` qutusuna bərabər miqyasla sığdırılır və döşəməyə qoyulur. Fayl
  yoxdursa, onun yerində eyni ölçüdə sadə qutu göstərilir.
- **Hotspot-lar:** hər otaqda bir ədəd, sonuncusu balkondur. Döşəmədə klik edilə bilən halqalar var.
- **Tavan** yalnız göz səviyyəsində görünür, yuxarıdan baxanda gizlənir.

### Tur (`tour.ts`)

Üç kamera rejimi var:

| Rejim | Kamera | İdarəetmə |
|---|---|---|
| Bina | Saxlanılmış orbit vəziyyəti | Fırlatma, zoom |
| Ümumi görünüş | Mənzilin üstündən, tavansız | Mənzil ətrafında orbit |
| Otaq | Hotspot-da, 1,6 m hündürlükdə | Sürüşdürərək 360° baxış, FOV 70° |

- Rejimlər arasındakı keçidlər hamardır (~0,9 s, ease-in-out). Kamera mövqeyi, baxış nöqtəsi və FOV
  birlikdə interpolyasiya olunur.
- Otağa girəndə kamera divara ən uzaq istiqamətə baxır. Bunun üçün 16 şüa göndərilir.
- **Balkon:** çatanda interyer modeli gizlədilir və əsl bina göstərilir (qonşu balkonlar, fasad).
  Baxış çölə doğru ±80° ilə məhdudlaşdırılır.
- Hər yeni əmr `generation` sayğacını artırır. Gec bitən köhnə uçuş və ya yükləmə heç nə etmir.

### Səhnə, işıq, gecə/gündüz (`setup.ts`)

- Səma qradiyent shader-lə çəkilən kürədir və kamera ilə birlikdə hərəkət edir. Duman üfüq rəngindədir.
- Günəş `DirectionalLight`-dır və kölgə salır. Kölgə qutusu binanı və ətrafı əhatə edir.
- ACES tone mapping istifadə olunur, rənglər sRGB-dədir.
- Gecə/gündüz `DAY` və `NIGHT` presetləri arasında 0,7 saniyəyə interpolyasiya olunur.
  `onNightProgress` callback-i statusları və qonşu pəncərələri yeniləyir.

## Performans (mobil)

| Tədbir | Harada |
|---|---|
| **Lazım olanda çəkmək (render on demand).** Boş dayananda 0 draw call gedir. | `setup.ts`: `invalidate()`, `consumeFrame()` |
| Kölgə xəritəsi yalnız səhnə dəyişəndə yenilənir (`shadowMap.autoUpdate = false`) | `setup.ts`, `invalidate(true)` |
| İnteryerdə kölgə qutusu mənzilə daraldılır, kölgələr kəskin olur (`focusShadows`) | `setup.ts`, `tour.ts` |
| Telefonda: pixel ratio ≤ 1,5, kölgə xəritəsi 1024, `PCFShadowMap` | `setup.ts` (`lowPower` = `pointer: coarse`) |
| Sıx ekranda (DPR ≥ 2) MSAA söndürülür | `setup.ts` |
| Statik həndəsə material üzrə birləşdirilir, ağaclar `InstancedMesh` ilə çəkilir | `building.ts`, `context.ts`, `interior.ts` |
| İnteryer kodu və modelləri lazy-load olunur | `tour.ts` → `import('./interior')` |
| Hover raycast kadrda ən çox 1 dəfə edilir | `main.ts` |

> **Vacib:** səhnədə kamera hərəkəti olmadan görünən nəsə dəyişirsə (görünüş, material, obyekt
> əlavə etmək), dəyişiklikdən sonra `ctx.invalidate()` çağırılmalıdır. Obyekt əlavə edilir, silinir,
> göstərilir və ya gizlədilirsə, `ctx.invalidate(true)` çağırılmalıdır, əks halda kölgələr köhnə qalır.
> İstifadəçi girişi (pointer, wheel, klaviatura) avtomatik `invalidate()` edir.

Build ölçüsü: əsas JS ~607 KB (gzip ilə ~159 KB, böyük hissəsi Three.js-dir), interyer chunk-ı
~50 KB (gzip ilə ~15 KB).

## Mebel modelləri

Mebel üçün [Kenney Furniture Kit](https://kenney.nl/assets/furniture-kit) (CC0) nəzərdə tutulub.
Avtomatik yükləmə mümkün olmadı, buna görə əl ilə yükləmək lazımdır:

1. Paketi saytdan yükləyin və ZIP-i açın.
2. GLB fayllarını `public/models/` qovluğuna kopyalayın.
3. Səhifəni yeniləyin.

`project.json`-dakı adlar: `loungeSofa`, `tableCoffee`, `cabinetTelevision`, `televisionModern`,
`bedDouble`, `cabinetBedDrawer`, `bookcaseClosedWide`, `kitchenCabinet`, `kitchenFridge`, `table`,
`bathtub`, `toilet`, `bathroomSink`, `coatRackStanding` (hamısı `.glb`). Paketdə ad fərqlidirsə,
konsolda `Model … tapılmadı` yazılır. Belə halda JSON-da adı düzəltmək lazımdır.

## Məlum məhdudiyyətlər və açıq məsələlər

- **Sahələr uyğun gəlmir:** plandakı otaq sahələrinin cəmi 84 m²-dir (divar qalınlığı nəzərə
  alınmır), kartdakı `area` isə 78,4 m²-dir. Tövsiyə: JSON-a hər otağın real sahəsini əlavə etmək.
- **Mebel GLB-ləri** hələ yüklənməyib, hazırda qutular göstərilir.
- **Mətbəxdə pəncərə yoxdur.** Pəncərələr tip səviyyəsində verilir. Mətbəxin xarici divarı isə hər
  mənzildə fərqlidir (bəzi mənzillərdə həmin divar qonşu ilə ortaqdır).
- **Demo e-poçt** `sales@example.com` yer tutucudur. Real layihədə şirkətin ünvanı yazılmalıdır.
- **Yoxlama yalnız emulyasiyada edilib.** Hamısı headless Edge-də (kompüter və telefon emulyasiyası)
  sınanıb. Real telefonda performans testi edilməyib.
- **Əsas bundle** 5-ci mərhələdən sonra ~60 KB böyüyüb. Səbəbi araşdırılmayıb.
- Divarlarda bəzi bucaqlardan nazik tikiş xətləri görünə bilər.
