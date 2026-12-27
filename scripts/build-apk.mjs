// Android APK derlemesi: Android Studio'nun JDK'sı ve SDK'sı ile Gradle'ı çalıştırır.
// İlk çalıştırmada yayın imza anahtarı (android/raf-release.jks) üretilir — bu dosyayı ve
// android/keystore.properties'i saklayın: uygulamayı güncellemek için aynı anahtar gerekir.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const android = join(root, 'android');
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const win = process.platform === 'win32';

const candidatesJava = [
  process.env.JAVA_HOME,
  win ? 'C:\\Program Files\\Android\\Android Studio\\jbr' : '/Applications/Android Studio.app/Contents/jbr/Contents/Home',
].filter(Boolean);
const JAVA_HOME = candidatesJava.find((p) => existsSync(join(p, 'bin', win ? 'java.exe' : 'java')));
if (!JAVA_HOME) throw new Error('JDK bulunamadı. Android Studio kurun ya da JAVA_HOME ayarlayın.');
const ANDROID_HOME =
  process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || (win ? join(process.env.LOCALAPPDATA, 'Android', 'Sdk') : join(process.env.HOME, 'Library/Android/sdk'));
const env = { ...process.env, JAVA_HOME, ANDROID_HOME, ANDROID_SDK_ROOT: ANDROID_HOME };
writeFileSync(join(android, 'local.properties'), `sdk.dir=${ANDROID_HOME.replace(/\\/g, '\\\\')}\n`);

const props = join(android, 'keystore.properties');
if (!existsSync(props)) {
  const pass = randomBytes(18).toString('base64url');
  execFileSync(
    join(JAVA_HOME, 'bin', win ? 'keytool.exe' : 'keytool'),
    ['-genkeypair', '-v', '-keystore', join(android, 'raf-release.jks'), '-alias', 'raf', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000',
      '-storepass', pass, '-keypass', pass, '-dname', 'CN=Raf, OU=Raf, O=Raf, C=TR'],
    { stdio: 'inherit', env },
  );
  writeFileSync(props, `storeFile=raf-release.jks\nstorePassword=${pass}\nkeyAlias=raf\nkeyPassword=${pass}\n`);
  console.log('Yayın imza anahtarı oluşturuldu: android/raf-release.jks (keystore.properties ile birlikte saklayın)');
}

const gradlew = join(android, win ? 'gradlew.bat' : 'gradlew');
execFileSync(gradlew, ['assembleDebug', 'assembleRelease', '--no-daemon', '--console=plain'], { cwd: android, stdio: 'inherit', env, shell: win });

const out = join(root, 'release');
mkdirSync(out, { recursive: true });
copyFileSync(join(android, 'app/build/outputs/apk/release/app-release.apk'), join(out, `Raf-${version}.apk`));
copyFileSync(join(android, 'app/build/outputs/apk/debug/app-debug.apk'), join(out, `Raf-${version}-debug.apk`));
console.log(`APK hazır: release/Raf-${version}.apk (ve test için release/Raf-${version}-debug.apk)`);
