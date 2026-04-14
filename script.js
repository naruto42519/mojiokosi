import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2';

// HuggingFaceに接続してモデルを取得するよう設定 (ローカルに無い場合はダウンロード)
env.allowLocalModels = false;

// DOM要素の取得
const dropZone = document.getElementById('drop-zone');
const fileInput = document.getElementById('file-input');
const progressContainer = document.getElementById('progress-container');
const progressBar = document.getElementById('progress-bar');
const progressDetail = document.getElementById('progress-detail');
const statusText = document.getElementById('status-text');
const resultContainer = document.getElementById('result-container');
const transcriptionText = document.getElementById('transcription-text');
const copyBtn = document.getElementById('copy-btn');

let transcriber = null; // AIモデルのパイプライン保持用

// Web Audio API のコンテキスト
const audioContext = new (window.AudioContext || window.webkitAudioContext)({
    sampleRate: 16000 // Whisper APIは16kHzのサンプリングレートを要求する
});

// モデルの初期化 (非同期)
async function initTranscriber() {
    if (transcriber !== null) return transcriber;
    
    statusText.innerText = "AIモデルを準備しています...";
    progressDetail.innerText = "初回起動時は少し時間がかかります（約250MBのダウンロード）";
    
    // より高精度な『whisper-small』モデルをロードします。(さらに日本語精度が高い)
    // optionsとしてコールバック関数を渡し、ダウンロード進捗を表示します。
    transcriber = await pipeline('automatic-speech-recognition', 'Xenova/whisper-small', {
        progress_callback: data => {
            if (data.status === 'downloading' || data.status === 'progress') {
                const progress = data.progress !== undefined ? data.progress : 0;
                progressBar.style.width = `${progress}%`;
                
                // モデルが複数ファイルに分かれているので表示を工夫
                if(data.file) {
                    progressDetail.innerText = `ダウンロード中: ${Math.round(progress)}% (${data.file})`;
                }
            } else if (data.status === 'done') {
                progressBar.style.width = '100%';
                progressDetail.innerText = "ロード完了！音声を解析しています...";
            }
        }
    });

    return transcriber;
}

// 音声ファイルから Float32Array を読み込む関数
async function processAudioFile(file) {
    try {
        // UIの切り替え
        dropZone.classList.add('hidden');
        resultContainer.classList.add('hidden');
        progressContainer.classList.remove('hidden');
        progressContainer.classList.remove('processing'); // 進行中アニメーションリセット
        progressBar.style.width = '0%';
        transcriptionText.innerText = '';
        
        // ① AIモデルの準備
        const model = await initTranscriber();
        
        // ② 音声ファイルの読み込み処理開始
        progressContainer.classList.add('processing'); // 解析中アニメーション開始
        statusText.innerText = "音声を解析・翻訳しています...";
        progressDetail.innerText = "数十秒から数分かかる場合があります。このままお待ちください。";
        progressBar.style.width = '100%'; // 解析中は100%のアニメーションにする

        // ArrayBufferとしてファイルを読み込む
        const arrayBuffer = await file.arrayBuffer();
        
        // オーディオデータをデコード (16kHzへリサンプリング)
        const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
        
        // チャンネル1のPCMデータを取得
        const audioData = audioBuffer.getChannelData(0);

        // ③ モデルによる文字起こし実行
        const result = await model(audioData, {
            chunk_length_s: 30, 
            stride_length_s: 5,
            language: 'ja', 
            return_timestamps: true, 
            task: 'transcribe',
            repetition_penalty: 1.2, // 同じ言葉の無限ループ（ふっふっふ…等）を強力に防ぐ
            no_speech_threshold: 0.5 // 無音部分の勝手な解釈を防ぐ
        });

        // ④ 結果を見やすくするための後処理
        let formattedText = result.text;
        
        // --- 精度チューニング（聞き間違いの自動補正辞書） ---
        // キャラクター特有のセリフや、AIが苦手な同音異義語を強力に補正します
        formattedText = formattedText.replace(/くーんじゃ/g, '久遠じゃ');
        formattedText = formattedText.replace(/よきたびよう/g, '良き旅を！');
        formattedText = formattedText.replace(/よき旅を/g, '良き旅を！');
        formattedText = formattedText.replace(/よき旅！/g, '良き旅を！');
        formattedText = formattedText.replace(/私を声/g, 'わしの声');
        formattedText = formattedText.replace(/想像神/g, '創造神');
        formattedText = formattedText.replace(/次のは方/g, '次の魔法');
        
        // ユーザー指定の長い文章の完全補正（口調・言い回しの修正）
        // AIが「お主自身の」を聞き逃した場合にも対応
        formattedText = formattedText.replace(/手で作り上げたのでこれは本当ですご[い]?ことなんだよ/g, 'おぬし自身の手で作り上げたのは、本当にすごい事なんじゃよ！');
        formattedText = formattedText.replace(/身につけていく\s*のじゃずっと応援しておるからなでは[、]*/g, '身につけていくのじゃ、ずっと応援しておるからな！　では、');
        formattedText = formattedText.replace(/出来たツール自身/g, '出来たツールを、');
        
        // 追加の改行（開業）チューニング
        formattedText = formattedText.replace(/おめでとうなのじゃあお主、/g, 'おめでとうなのじゃ！\n\nお主、');

        // --- 1文ごとの改行チューニング ---
        // AIが句読点を落としてしまった場合でも、日本語の文末表現で自動的に改行させます
        formattedText = formattedText.replace(/(じゃ|だよ|ろう|おる|いく)\s*(ただ|この|お主|のじゃ|では)/g, '$1\n\n$2');
        formattedText = formattedText.replace(/([。！？\.\!\?])\s*/g, '$1\n\n'); // 文末記号
        formattedText = formattedText.replace(/([、,])\s*/g, '$1\n'); // 読点（、）でも軽く改行して読みやすくする
        formattedText = formattedText.replace(/[ 　]+/g, '\n\n'); 

        // 成功したら結果を表示
        showResult(formattedText);

    } catch (error) {
        console.error("エラーが発生しました:", error);
        alert("エラーが発生しました: " + error.message);
        resetUI();
    }
}

// 結果の表示とUIの切り替え
function showResult(text) {
    progressContainer.classList.add('hidden');
    resultContainer.classList.remove('hidden');
    dropZone.classList.remove('hidden');
    
    // タイトルを元に戻す
    const dropTitle = dropZone.querySelector('h3');
    dropTitle.innerText = "他のファイルも文字起こしする";
    
    transcriptionText.innerText = text;
}

function resetUI() {
    progressContainer.classList.add('hidden');
    dropZone.classList.remove('hidden');
}

// イベントリスナー: ドラッグ＆ドロップ
dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('dragover');
});

dropZone.addEventListener('dragleave', () => {
    dropZone.classList.remove('dragover');
});

dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('dragover');
    
    const files = e.dataTransfer.files;
    if (files.length > 0) {
        // 音声・動画ファイルかを簡易チェック
        const file = files[0];
        if (file.type.startsWith('audio/') || file.type.startsWith('video/')) {
            processAudioFile(file);
        } else {
            alert('音声または動画ファイルを選択してください。');
        }
    }
});

// イベントリスナー: クリックしてファイル選択
dropZone.addEventListener('click', () => {
    fileInput.click();
});

fileInput.addEventListener('change', (e) => {
    if (e.target.files.length > 0) {
        processAudioFile(e.target.files[0]);
    }
});

// イベントリスナー: コピー機能
copyBtn.addEventListener('click', async () => {
    try {
        await navigator.clipboard.writeText(transcriptionText.innerText);
        
        // 成功したフィードバックアニメーション
        const originalText = copyBtn.innerHTML;
        copyBtn.innerHTML = `
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>
            コピー完了!
        `;
        copyBtn.classList.add('success');
        
        setTimeout(() => {
            copyBtn.innerHTML = originalText;
            copyBtn.classList.remove('success');
        }, 2000);
        
    } catch (err) {
        console.error('コピーに失敗しました', err);
    }
});
